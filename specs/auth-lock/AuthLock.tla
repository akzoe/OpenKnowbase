------------------------------- MODULE AuthLock -------------------------------
(***************************************************************************)
(* Implicit account-lock state machine of this app.                       *)
(*                                                                         *)
(* The machine is not written as a state machine. `Users` sets `auth:     *)
(* true` (src/collections/Users.ts). Payload 3.96.0 then defaults         *)
(* maxLoginAttempts = 5, lockTime = 600000, useSessions = true. The       *)
(* generated migration stores the state in three places:                  *)
(*                                                                         *)
(*   users.login_attempts          -- attempts                             *)
(*   users.lock_until              -- locked  (timestamp in the future)   *)
(*   users_sessions                -- at least one row enables the sweep  *)
(*                                                                         *)
(* Transitions live in payload 3.96.0:                                     *)
(*   packages/payload/src/auth/operations/login.ts                         *)
(*   packages/payload/src/auth/strategies/local/incrementLoginAttempts.ts  *)
(*                                                                         *)
(* Account states (Max = 5):                                               *)
(*                                                                         *)
(*   S0 .. S4   attempts = n, lockUntil empty, n < Max                     *)
(*   Locked     lockUntil in the future                                    *)
(*                                                                         *)
(* Sequential failed login, snapshot + 1 < Max:                            *)
(*   Sn -> S(n+1)     atomic $inc only, no sweep                           *)
(* Sequential failed login, snapshot + 1 >= Max:                           *)
(*   S4 -> Locked     $inc and lockUntil in the same write                 *)
(* Successful login, or resetPassword, or lockTime elapsing:              *)
(*   Locked -> S0     (not steps of this spec; the race is inside lockout)*)
(*                                                                         *)
(* Each in-flight failed login also has a program counter that the        *)
(* database does not store:                                               *)
(*                                                                         *)
(*   read -> inc -> after -> done                                          *)
(*                      \-> setLock -> sweep -> done                       *)
(*                                                                         *)
(* `read` is checkLoginPermission. `inc` is the atomic                    *)
(* `{loginAttempts: {$inc: 1}}` update; lockUntil is added to that write  *)
(* only when the STALE snapshot already predicted the threshold. `after`  *)
(* inspects the row that update returned. If the counter is now >= Max    *)
(* but the returned lockUntil is still empty (parallel $incs crossed the  *)
(* threshold), `setLock` writes lockUntil, then `sweep` runs because      *)
(* useSessions is on and the user has a session row.                      *)
(*                                                                         *)
(* The sweep assigns `user.loginAttempts = updatedLoginAttempts - 1`      *)
(* (the subtraction is meant for the in-memory user of THIS request) and, *)
(* when this request itself did not observe attempts-before-inc >= Max,   *)
(* leaves `user.lockUntil` as the empty value from `read`. It then calls  *)
(* `updateOne({ data: user })`. That persists the stale counter and       *)
(* clears the lock the previous statement just wrote. The same document   *)
(* still carries hash, salt, and the reset-token fields from `read`, so   *)
(* the write also rolls back a password reset that committed in between.  *)
(*                                                                         *)
(* Buggy = TRUE, HasSession = TRUE models that write.                     *)
(* Buggy = FALSE models the same interleaving with the sweep persisting   *)
(* only the filtered sessions (updatedAt may be bumped alongside them).   *)
(* patches/payload@3.96.0.patch is that fix for the published dist file.  *)
(* HasSession = FALSE is the useSessions off (or zero session rows) path, *)
(* which never reaches the write.                                         *)
(*                                                                         *)
(* Init is attempts = Max - 2, unlocked. That state is reachable from a   *)
(* fresh account by Max - 2 sequential failures; SequentialPrefix.tla     *)
(* checks that prefix. Lock expiry is out of scope: lockTime is ten       *)
(* minutes and this race is a handful of requests.                        *)
(***************************************************************************)

EXTENDS Naturals

CONSTANTS Max, Buggy, HasSession

ASSUME Max \in Nat /\ Max >= 2
ASSUME Buggy \in BOOLEAN
ASSUME HasSession \in BOOLEAN

Procs == {"f1", "f2"}
InitAttempts == Max - 2

VARIABLES
  attempts,  \* users.login_attempts
  locked,    \* users.lock_until is in the future
  failures,  \* how many failed logins have committed an $inc
  pc,        \* per-request program counter
  snap,      \* loginAttempts read at checkLoginPermission
  observed,  \* loginAttempts returned by the $inc update
  sawLock    \* lockUntil returned by that same update (not re-read later)

vars == <<attempts, locked, failures, pc, snap, observed, sawLock>>

Init ==
  /\ attempts = InitAttempts
  /\ failures = InitAttempts
  /\ locked = FALSE
  /\ pc = [p \in Procs |-> "read"]
  /\ snap = [p \in Procs |-> 0]
  /\ observed = [p \in Procs |-> 0]
  /\ sawLock = [p \in Procs |-> FALSE]

\* checkLoginPermission rejects a locked account before any increment.
ReadLocked(p) ==
  /\ pc[p] = "read"
  /\ locked
  /\ pc' = [pc EXCEPT ![p] = "done"]
  /\ UNCHANGED <<attempts, locked, failures, snap, observed, sawLock>>

ReadOpen(p) ==
  /\ pc[p] = "read"
  /\ ~locked
  /\ snap' = [snap EXCEPT ![p] = attempts]
  /\ pc' = [pc EXCEPT ![p] = "inc"]
  /\ UNCHANGED <<attempts, locked, failures, observed, sawLock>>

\* Atomic $inc. lockUntil is written here only when the stale snapshot
\* already predicted that this one failure would reach Max.
Inc(p) ==
  /\ pc[p] = "inc"
  /\ LET willReach == snap[p] + 1 >= Max
         newAttempts == attempts + 1
         newLocked == IF willReach THEN TRUE ELSE locked
     IN /\ attempts' = newAttempts
        /\ failures' = failures + 1
        /\ locked' = newLocked
        /\ observed' = [observed EXCEPT ![p] = newAttempts]
        /\ sawLock' = [sawLock EXCEPT ![p] = newLocked]
        /\ pc' = [pc EXCEPT ![p] = "after"]
        /\ UNCHANGED snap

\* Branch on the row returned by $inc. The code does not re-read lockUntil.
After(p) ==
  /\ pc[p] = "after"
  /\ pc' = [pc EXCEPT ![p] =
       IF observed[p] >= Max /\ ~sawLock[p] THEN "setLock" ELSE "done"]
  /\ UNCHANGED <<attempts, locked, failures, snap, observed, sawLock>>

SetLock(p) ==
  /\ pc[p] = "setLock"
  /\ locked' = TRUE
  /\ pc' = [pc EXCEPT ![p] = "sweep"]
  /\ UNCHANGED <<attempts, failures, snap, observed, sawLock>>

\* Session cleanup. The code filters session rows, then writes the whole
\* in-memory user. That user still carries loginAttempts = observed - 1
\* and, when observed - 1 < Max, the empty lockUntil from `read`.
Sweep(p) ==
  /\ pc[p] = "sweep"
  /\ IF HasSession /\ Buggy
     THEN /\ attempts' = observed[p] - 1
          /\ locked' = (observed[p] - 1 >= Max)
          /\ pc' = [pc EXCEPT ![p] = "done"]
          /\ UNCHANGED <<failures, snap, observed, sawLock>>
     ELSE /\ pc' = [pc EXCEPT ![p] = "done"]
          /\ UNCHANGED <<attempts, locked, failures, snap, observed, sawLock>>

Tick ==
  /\ \A p \in Procs : pc[p] = "done"
  /\ UNCHANGED vars

Next ==
  \/ \E p \in Procs :
       ReadLocked(p) \/ ReadOpen(p) \/ Inc(p) \/ After(p) \/ SetLock(p) \/ Sweep(p)
  \/ Tick

Spec == Init /\ [][Next]_vars

TypeOK ==
  /\ attempts \in Nat
  /\ failures \in Nat
  /\ locked \in BOOLEAN
  /\ pc \in [Procs -> {"read", "inc", "after", "setLock", "sweep", "done"}]
  /\ snap \in [Procs -> Nat]
  /\ observed \in [Procs -> Nat]
  /\ sawLock \in [Procs -> BOOLEAN]

\* The $inc is the source of truth for the counter. A later absolute write
\* of the in-memory value drops every increment that landed after the snapshot.
AttemptsMatch == attempts = failures

\* Between requests (every login has returned), crossing Max holds the lock.
Quiescent == \A p \in Procs : pc[p] \in {"read", "done"}

LockedWhenDue == ~(Quiescent /\ failures >= Max /\ ~locked)

=============================================================================

--------------------------- MODULE SequentialPrefix ---------------------------
(***************************************************************************)
(* Prefix of AuthLock. A fresh user (attempts = 0, unlocked) reaches      *)
(* attempts = Max - 2 still unlocked, using only the $inc branch.         *)
(*                                                                         *)
(* For every failed login whose snapshot satisfies snap + 1 < Max,        *)
(* willReach is false, so incrementLoginAttempts neither sets lockUntil   *)
(* nor enters the session sweep. Repeating that step Max - 2 times is     *)
(* the initial state of AuthLock (Max = 5 starts the race at 3).          *)
(***************************************************************************)

EXTENDS Naturals

CONSTANTS Max

ASSUME Max \in Nat /\ Max >= 2

VARIABLES attempts, locked, failures, pc

vars == <<attempts, locked, failures, pc>>

Init ==
  /\ attempts = 0
  /\ locked = FALSE
  /\ failures = 0
  /\ pc = "read"

Read ==
  /\ pc = "read"
  /\ attempts < Max - 2
  /\ pc' = "inc"
  /\ UNCHANGED <<attempts, locked, failures>>

\* snap = attempts and attempts <= Max - 3, so snap + 1 <= Max - 2 < Max.
Inc ==
  /\ pc = "inc"
  /\ attempts + 1 < Max
  /\ attempts' = attempts + 1
  /\ failures' = failures + 1
  /\ locked' = FALSE
  /\ pc' = "read"

Stop ==
  /\ pc = "read"
  /\ attempts = Max - 2
  /\ pc' = "done"
  /\ UNCHANGED <<attempts, locked, failures>>

Tick ==
  /\ pc = "done"
  /\ UNCHANGED vars

Next == Read \/ Inc \/ Stop \/ Tick

Spec == Init /\ [][Next]_vars
Fair == Spec /\ WF_vars(Next)

StillUnder ==
  /\ ~locked
  /\ attempts = failures
  /\ attempts <= Max - 2

Reached ==
  /\ pc = "done"
  /\ attempts = Max - 2
  /\ failures = Max - 2
  /\ ~locked

Liveness == <>Reached

=============================================================================

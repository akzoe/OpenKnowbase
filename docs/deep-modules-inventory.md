# 深模块扫描附录 · 文件与依赖

对应[主报告](deep-modules.md)。覆盖 291 个文件，按仓库相对路径排序。编号只用于本次快照。保留迁移前文件名和依赖，链接指向迁移后对应源码。

机会编号表示该文件涉及的设计问题，允许交叉。T 为验证入口或夹具，X00 表示本轮保留。关联测试是建议回归范围，不表示测试已覆盖每种行为。

“依赖”与“被引用”均为直接文件编号，含测试。上标 ᵗ 表示仅在纳入编译前依赖后出现的方向。M 单列文字形式的本地 `vi.mock` 等替身引用者，已按文件对去重，不计入导入图。— 表示未观察到，框架入口、命令启动、HTTP 和运行时读文件不会自动形成导入边。

## 应用及框架（147）

| 编号 | 文件 | 机会 | 依赖 | 被引用 | M |
|---|---|---|---|---|---|
| 012 | [`src/app/(frontend)/(creator)/CreatorForm.tsx`](../src/app/(frontend)/(creator)/CreatorForm.tsx) | X05 | 013 022 185 | 016 017 018 019 | — |
| 013 | [`src/app/(frontend)/(creator)/actions.ts`](../src/app/(frontend)/(creator)/actions.ts) | K01 K04 K07 | 187 | 012 | — |
| 014 | [`src/app/(frontend)/(creator)/creator-dashboard/page.tsx`](../src/app/(frontend)/(creator)/creator-dashboard/page.tsx) | K08 | 021 185 187 | — | — |
| 015 | [`src/app/(frontend)/(creator)/creator-earnings/page.tsx`](../src/app/(frontend)/(creator)/creator-earnings/page.tsx) | O02 | 021 025 122ᵗ 186 188 | — | — |
| 016 | [`src/app/(frontend)/(creator)/creator-onboarding/page.tsx`](../src/app/(frontend)/(creator)/creator-onboarding/page.tsx) | O03 | 012 180 185 188 | — | — |
| 017 | [`src/app/(frontend)/(creator)/creator-products/[knowledgeBaseId]/page.tsx`](../src/app/(frontend)/(creator)/creator-products/[knowledgeBaseId]/page.tsx) | K08 | 012 021 184 185 187 | — | — |
| 018 | [`src/app/(frontend)/(creator)/kb-create/page.tsx`](../src/app/(frontend)/(creator)/kb-create/page.tsx) | K01 K04 K07 | 012 021 180 185 | — | — |
| 019 | [`src/app/(frontend)/(creator)/kb-note-edit/[id]/page.tsx`](../src/app/(frontend)/(creator)/kb-note-edit/[id]/page.tsx) | K04 | 012 021 185 187 | — | — |
| 020 | [`src/app/(frontend)/(creator)/layout.tsx`](../src/app/(frontend)/(creator)/layout.tsx) | X05 | 185 | — | — |
| 021 | [`src/app/(frontend)/(creator)/ui.tsx`](../src/app/(frontend)/(creator)/ui.tsx) | K01 K04 K07 | 187 241ᵗ | 014 015 017 018 019 | — |
| 022 | [`src/app/(frontend)/ConfirmSubmit.tsx`](../src/app/(frontend)/ConfirmSubmit.tsx) | X05 | 131 185 | 012 030 037 040 044 054 122 | — |
| 023 | [`src/app/(frontend)/PageSkeleton.tsx`](../src/app/(frontend)/PageSkeleton.tsx) | X05 | — | 036 113 | — |
| 024 | [`src/app/(frontend)/SiteShell.tsx`](../src/app/(frontend)/SiteShell.tsx) | I04 X05 | 111ᵗ 117 130 241ᵗ | 105 | — |
| 025 | [`src/app/(frontend)/Statement.tsx`](../src/app/(frontend)/Statement.tsx) | O02 | 122 185 188 | 015 044 | — |
| 026 | [`src/app/(frontend)/_discovery/cards.tsx`](../src/app/(frontend)/_discovery/cards.tsx) | R06 | 027 | 097 104 120 | — |
| 027 | [`src/app/(frontend)/_discovery/catalog.ts`](../src/packages/discovery/search.ts) | R06 R08 O05 | 180 183 184 241ᵗ | 026 066 068 097 104 120 174 270 | — |
| 028 | [`src/app/(frontend)/_discovery/events.tsx`](../src/app/(frontend)/_discovery/events.tsx) | R07 | — | 120 | — |
| 029 | [`src/app/(frontend)/_identity/AuthLayout.tsx`](../src/app/(frontend)/_identity/AuthLayout.tsx) | X05 | 185 | 115 119 127 | — |
| 030 | [`src/app/(frontend)/_identity/Forms.tsx`](../src/app/(frontend)/_identity/Forms.tsx) | I02 I03 I06 I07 | 022 034 112 116 179 185 | 041 115 119 127 | — |
| 031 | [`src/app/(frontend)/account/AccountNav.tsx`](../src/app/(frontend)/account/AccountNav.tsx) | X05 | — | 035 037 039 041 | — |
| 032 | [`src/app/(frontend)/account/AccountRedirect.tsx`](../src/app/(frontend)/account/AccountRedirect.tsx) | X05 | — | 039 | — |
| 033 | [`src/app/(frontend)/account/error.tsx`](../src/app/(frontend)/account/error.tsx) | X05 | — | — | — |
| 034 | [`src/app/(frontend)/account/format.ts`](../src/app/(frontend)/account/format.ts) | X05 | — | 030 035 037 128 | — |
| 035 | [`src/app/(frontend)/account/library/page.tsx`](../src/app/(frontend)/account/library/page.tsx) | R04 | 031 034 164 180 185 | — | — |
| 036 | [`src/app/(frontend)/account/loading.tsx`](../src/app/(frontend)/account/loading.tsx) | X05 | 023 | — | — |
| 037 | [`src/app/(frontend)/account/orders/page.tsx`](../src/app/(frontend)/account/orders/page.tsx) | P07 | 022 031 034 038 122 165 180 185 186 220 221 | — | — |
| 038 | [`src/app/(frontend)/account/orders/refund-status.ts`](../src/app/(frontend)/account/orders/refund-status.ts) | P07 | — | 037 049 | — |
| 039 | [`src/app/(frontend)/account/page.tsx`](../src/app/(frontend)/account/page.tsx) | I01 | 031 032 180 185 | — | — |
| 040 | [`src/app/(frontend)/account/profile/AvatarForm.tsx`](../src/app/(frontend)/account/profile/AvatarForm.tsx) | I09 | 022 | 041 | — |
| 041 | [`src/app/(frontend)/account/profile/page.tsx`](../src/app/(frontend)/account/profile/page.tsx) | I09 I03 | 030 031 040 114 180 181 185 190 196 | — | — |
| 042 | [`src/app/(frontend)/admin/actions.ts`](../src/app/(frontend)/admin/actions.ts) | P05 P06 K02 O04 | 180 186 187 192 220 221 | 043 049 055 264 | 283 |
| 043 | [`src/app/(frontend)/admin/content-review/page.tsx`](../src/app/(frontend)/admin/content-review/page.tsx) | K02 K09 | 042 055 | — | — |
| 044 | [`src/app/(frontend)/admin/finance/page.tsx`](../src/app/(frontend)/admin/finance/page.tsx) | O02 | 022 025 054 055 180 185 186 188 | — | — |
| 045 | [`src/app/(frontend)/admin/kbs/[id]/form.tsx`](../src/app/(frontend)/admin/kbs/[id]/form.tsx) | K01 K02 K03 K04 K05 K06 K07 X06 | — | 046 | — |
| 046 | [`src/app/(frontend)/admin/kbs/[id]/page.tsx`](../src/app/(frontend)/admin/kbs/[id]/page.tsx) | K01 K02 K03 K04 K05 K06 K07 X06 | 045 055 167 180 184 185 | — | — |
| 047 | [`src/app/(frontend)/admin/kbs/page.tsx`](../src/app/(frontend)/admin/kbs/page.tsx) | K06 O04 O07 | 055 | — | — |
| 048 | [`src/app/(frontend)/admin/layout.tsx`](../src/app/(frontend)/admin/layout.tsx) | X05 | — | — | — |
| 049 | [`src/app/(frontend)/admin/orders/page.tsx`](../src/app/(frontend)/admin/orders/page.tsx) | P05 P06 P07 | 038 042 055 185 186 221 | — | — |
| 050 | [`src/app/(frontend)/admin/reconciliation/actions.ts`](../src/app/(frontend)/admin/reconciliation/actions.ts) | O01 | 202 | 051 283 | — |
| 051 | [`src/app/(frontend)/admin/reconciliation/page.tsx`](../src/app/(frontend)/admin/reconciliation/page.tsx) | O01 | 050 054 055 185 200 202 | 283 | — |
| 052 | [`src/app/(frontend)/admin/support/page.tsx`](../src/app/(frontend)/admin/support/page.tsx) | O06 | 055 128 180 218 | 287 | — |
| 053 | [`src/app/(frontend)/admin/users/page.tsx`](../src/app/(frontend)/admin/users/page.tsx) | O03 O04 | 055 | — | — |
| 054 | [`src/app/(frontend)/admin/workspace-submit.tsx`](../src/app/(frontend)/admin/workspace-submit.tsx) | O07 X06 | 022 | 044 051 055 | — |
| 055 | [`src/app/(frontend)/admin/workspace.tsx`](../src/app/(frontend)/admin/workspace.tsx) | O07 X06 | 042 054 180 184 185 | 043 044 046 047 049 051 052 053 | — |
| 056 | [`src/app/(frontend)/api/admin/earnings/route.ts`](../src/app/(frontend)/api/admin/earnings/route.ts) | H06 | 203 | — | — |
| 057 | [`src/app/(frontend)/api/admin/posts/[id]/pin/route.ts`](../src/app/(frontend)/api/admin/posts/[id]/pin/route.ts) | H06 | 203 | — | — |
| 058 | [`src/app/(frontend)/api/admin/posts/[id]/route.ts`](../src/app/(frontend)/api/admin/posts/[id]/route.ts) | H06 | 203 | — | — |
| 059 | [`src/app/(frontend)/api/admin/posts/route.ts`](../src/app/(frontend)/api/admin/posts/route.ts) | H06 | 203 | — | — |
| 060 | [`src/app/(frontend)/api/admin/withdrawals/route.ts`](../src/app/(frontend)/api/admin/withdrawals/route.ts) | H06 | 203 | — | — |
| 061 | [`src/app/(frontend)/api/auth/login/route.ts`](../src/app/(frontend)/api/auth/login/route.ts) | I02 | 194 | 273 | — |
| 062 | [`src/app/(frontend)/api/auth/logout/route.ts`](../src/app/(frontend)/api/auth/logout/route.ts) | I02 | 194 | 273 | — |
| 063 | [`src/app/(frontend)/api/categories/route.ts`](../src/app/(frontend)/api/categories/route.ts) | H06 | 203 | — | — |
| 064 | [`src/app/(frontend)/api/comments/[id]/route.ts`](../src/app/(frontend)/api/comments/[id]/route.ts) | H06 | 203 | — | — |
| 065 | [`src/app/(frontend)/api/comments/route.ts`](../src/app/(frontend)/api/comments/route.ts) | H06 | 203 | — | — |
| 066 | [`src/app/(frontend)/api/creator-public/[username]/route.ts`](../src/app/(frontend)/api/creator-public/[username]/route.ts) | R06 | 027 183 | 174 | — |
| 067 | [`src/app/(frontend)/api/discovery/events/route.ts`](../src/app/(frontend)/api/discovery/events/route.ts) | R07 | 184 205 | 174 270 | — |
| 068 | [`src/app/(frontend)/api/discovery/route.ts`](../src/app/(frontend)/api/discovery/route.ts) | R06 | 027 | 174 270 | — |
| 069 | [`src/app/(frontend)/api/follows/route.ts`](../src/app/(frontend)/api/follows/route.ts) | H06 | 203 | — | — |
| 070 | [`src/app/(frontend)/api/health/live/route.ts`](../src/app/(frontend)/api/health/live/route.ts) | H03 | — | 261 | — |
| 071 | [`src/app/(frontend)/api/health/ready/route.ts`](../src/app/(frontend)/api/health/ready/route.ts) | H03 | 163 | 261 | — |
| 072 | [`src/app/(frontend)/api/knowledge-base-products/checkout/route.ts`](../src/app/(frontend)/api/knowledge-base-products/checkout/route.ts) | P01 P10 | 074 124 163 180 186 205 220 | 178 268 279 | — |
| 073 | [`src/app/(frontend)/api/knowledge-base-products/orders/payment-intent/route.ts`](../src/app/(frontend)/api/knowledge-base-products/orders/payment-intent/route.ts) | P10 | 074 124 163 180 203 205 | 178 279 | — |
| 074 | [`src/app/(frontend)/api/knowledge-base-products/orders/payment.ts`](../src/packages/payments/lib/payment.ts) | P10 | 125 163 | 072 073 | — |
| 075 | [`src/app/(frontend)/api/knowledge-base-products/orders/status/route.ts`](../src/app/(frontend)/api/knowledge-base-products/orders/status/route.ts) | P10 | 124 163 220 | 084 178 261 | — |
| 076 | [`src/app/(frontend)/api/knowledge-notes/[id]/route.ts`](../src/app/(frontend)/api/knowledge-notes/[id]/route.ts) | R03 | 199 | 260 | — |
| 077 | [`src/app/(frontend)/api/likes/route.ts`](../src/app/(frontend)/api/likes/route.ts) | H06 | 203 | — | — |
| 078 | [`src/app/(frontend)/api/messages/[id]/route.ts`](../src/app/(frontend)/api/messages/[id]/route.ts) | H06 | 203 | — | — |
| 079 | [`src/app/(frontend)/api/messages/route.ts`](../src/app/(frontend)/api/messages/route.ts) | H06 | 203 | — | — |
| 080 | [`src/app/(frontend)/api/notifications/[id]/route.ts`](../src/app/(frontend)/api/notifications/[id]/route.ts) | H06 | 203 | — | — |
| 081 | [`src/app/(frontend)/api/notifications/route.ts`](../src/app/(frontend)/api/notifications/route.ts) | H06 | 203 | — | — |
| 082 | [`src/app/(frontend)/api/orders/cancel/route.ts`](../src/app/(frontend)/api/orders/cancel/route.ts) | P03 | 163 186 205 220 | 178 261 | — |
| 083 | [`src/app/(frontend)/api/orders/route.ts`](../src/app/(frontend)/api/orders/route.ts) | P07 | 163 165 180 | 261 | — |
| 084 | [`src/app/(frontend)/api/payments/status/route.ts`](../src/app/(frontend)/api/payments/status/route.ts) | P10 | 075 203 | 279 281 | — |
| 085 | [`src/app/(frontend)/api/posts/[id]/route.ts`](../src/app/(frontend)/api/posts/[id]/route.ts) | H06 | 203 | — | — |
| 086 | [`src/app/(frontend)/api/posts/route.ts`](../src/app/(frontend)/api/posts/route.ts) | H06 | 203 | — | — |
| 087 | [`src/app/(frontend)/api/search/route.ts`](../src/app/(frontend)/api/search/route.ts) | H06 | 203 | — | — |
| 088 | [`src/app/(frontend)/api/v1/account/avatar/route.ts`](../src/app/(frontend)/api/v1/account/avatar/route.ts) | I09 | 163 180 181 184 205 | 178 267 | — |
| 089 | [`src/app/(frontend)/api/v1/account/me/route.ts`](../src/app/(frontend)/api/v1/account/me/route.ts) | I03 | 163 180 | 090 261 | — |
| 090 | [`src/app/(frontend)/api/v1/account/profile/route.ts`](../src/app/(frontend)/api/v1/account/profile/route.ts) | I03 | 089 163 180 194 195 | 178 273 | — |
| 091 | [`src/app/(frontend)/api/v1/creator/dashboard/route.ts`](../src/app/(frontend)/api/v1/creator/dashboard/route.ts) | K08 | 163 180 184 187 241ᵗ | 175 269 | — |
| 092 | [`src/app/(frontend)/api/v1/health/route.ts`](../src/app/(frontend)/api/v1/health/route.ts) | H03 | 163 | 174 261 | — |
| 093 | [`src/app/(frontend)/api/v1/posts/[id]/route.ts`](../src/app/(frontend)/api/v1/posts/[id]/route.ts) | H06 | 203 | — | — |
| 094 | [`src/app/(frontend)/api/v1/posts/route.ts`](../src/app/(frontend)/api/v1/posts/route.ts) | H06 | 203 | — | — |
| 095 | [`src/app/(frontend)/checkout/[knowledgeBaseId]/page.tsx`](../src/app/(frontend)/checkout/[knowledgeBaseId]/page.tsx) | P01 P10 | 121 122 124 125 180 186 196 220 | 279 | — |
| 096 | [`src/app/(frontend)/creator-profile/[username]/not-found.tsx`](../src/app/(frontend)/creator-profile/[username]/not-found.tsx) | R06 | 185 | — | — |
| 097 | [`src/app/(frontend)/creator-profile/[username]/page.tsx`](../src/app/(frontend)/creator-profile/[username]/page.tsx) | R06 | 026 027 183 185 205 | — | — |
| 098 | [`src/app/(frontend)/error.tsx`](../src/app/(frontend)/error.tsx) | X05 | 130 | 155 | — |
| 099 | [`src/app/(frontend)/kb-note/[id]/RecentReading.tsx`](../src/app/(frontend)/kb-note/[id]/RecentReading.tsx) | R04 | 100 | 102 | — |
| 100 | [`src/app/(frontend)/kb-note/[id]/actions.ts`](../src/app/(frontend)/kb-note/[id]/actions.ts) | R04 | 180 184 199 | 099 178 260 | — |
| 101 | [`src/app/(frontend)/kb-note/[id]/not-found.tsx`](../src/app/(frontend)/kb-note/[id]/not-found.tsx) | R03 | 185 | — | — |
| 102 | [`src/app/(frontend)/kb-note/[id]/page.tsx`](../src/app/(frontend)/kb-note/[id]/page.tsx) | R03 | 099 180 185 199 205 | — | — |
| 103 | [`src/app/(frontend)/kb-profile/[id]/not-found.tsx`](../src/app/(frontend)/kb-profile/[id]/not-found.tsx) | R01 R02 | 185 | — | — |
| 104 | [`src/app/(frontend)/kb-profile/[id]/page.tsx`](../src/app/(frontend)/kb-profile/[id]/page.tsx) | R01 R02 | 026 027 180 183 185 196 197 205 | 260 | — |
| 105 | [`src/app/(frontend)/layout.tsx`](../src/app/(frontend)/layout.tsx) | X05 | 024 111 180 205 | — | — |
| 106 | [`src/app/(frontend)/learn/[[...path]]/route.ts`](../src/app/(frontend)/learn/[[...path]]/route.ts) | H06 | — | 288 | — |
| 107 | [`src/app/(frontend)/legal/[section]/page.tsx`](../src/app/(frontend)/legal/[section]/page.tsx) | H04 | 108 111 205 | 274 | — |
| 108 | [`src/app/(frontend)/legal/document.tsx`](../src/app/(frontend)/legal/document.tsx) | H04 | 111 112 185 | 107 110 | — |
| 109 | [`src/app/(frontend)/legal/hash-redirect.tsx`](../src/app/(frontend)/legal/hash-redirect.tsx) | H04 | — | 110 | — |
| 110 | [`src/app/(frontend)/legal/page.tsx`](../src/app/(frontend)/legal/page.tsx) | H04 | 108 109 111 | 274 | — |
| 111 | [`src/app/(frontend)/legal/sections.ts`](../src/packages/legal/documents.ts) | H04 | — | 024ᵗ 105 107 108 110 158 174 274 | — |
| 112 | [`src/app/(frontend)/legal/version.ts`](../src/packages/legal/version.ts) | H04 | — | 030 108 114 174 175 186 187 189 191 206 207 268 269 272 274 280 284 | — |
| 113 | [`src/app/(frontend)/loading.tsx`](../src/app/(frontend)/loading.tsx) | X05 | 023 130 | — | — |
| 114 | [`src/app/(frontend)/login/SocialLogin.tsx`](../src/app/(frontend)/login/SocialLogin.tsx) | I08 | 112 180 185 196 206 207 208 | 041 115 | — |
| 115 | [`src/app/(frontend)/login/page.tsx`](../src/app/(frontend)/login/page.tsx) | I06 I07 | 029 030 114 180 190 196 | — | — |
| 116 | [`src/app/(frontend)/login/register.ts`](../src/app/(frontend)/login/register.ts) | I06 I07 | 179ᵗ 189 | 030 273 280 | — |
| 117 | [`src/app/(frontend)/nav.tsx`](../src/app/(frontend)/nav.tsx) | I04 X05 | 131 179 185 241ᵗ | 024 | — |
| 118 | [`src/app/(frontend)/not-found.tsx`](../src/app/(frontend)/not-found.tsx) | X05 | — | 156 | — |
| 119 | [`src/app/(frontend)/orders/lookup/page.tsx`](../src/app/(frontend)/orders/lookup/page.tsx) | P08 | 029 030 180 | — | — |
| 120 | [`src/app/(frontend)/page.tsx`](../src/app/(frontend)/page.tsx) | R06 | 026 027 028 180 185 205 | 270 | — |
| 121 | [`src/app/(frontend)/payment/SubmitOrder.tsx`](../src/app/(frontend)/payment/SubmitOrder.tsx) | X05 | 185 | 095 123 129 | — |
| 122 | [`src/app/(frontend)/payment/flow.tsx`](../src/app/(frontend)/payment/flow.tsx) | X05 | 022 185 | 015ᵗ 025 037 095 123 126 | — |
| 123 | [`src/app/(frontend)/payment/qr/page.tsx`](../src/app/(frontend)/payment/qr/page.tsx) | P10 | 121 122 124 125 180 186 220 | 279 | — |
| 124 | [`src/app/(frontend)/payment/receipt.ts`](../src/packages/payments/status.ts) | P10 | 171 186 220 221 | 072 073 075 095 123 125 126 174 | — |
| 125 | [`src/app/(frontend)/payment/start.ts`](../src/packages/payments/start.ts) | P10 | 124 205 220 221 | 074 095 123 | — |
| 126 | [`src/app/(frontend)/payment/success/page.tsx`](../src/app/(frontend)/payment/success/page.tsx) | P10 | 122 124 180 183 186 220 | 279 | — |
| 127 | [`src/app/(frontend)/recover/page.tsx`](../src/app/(frontend)/recover/page.tsx) | I06 I07 | 029 030 180 190 196 204 | — | — |
| 128 | [`src/app/(frontend)/support/details.tsx`](../src/app/(frontend)/support/details.tsx) | O06 | 034 218 | 052 129 | — |
| 129 | [`src/app/(frontend)/support/page.tsx`](../src/app/(frontend)/support/page.tsx) | O06 | 121 128 180 185 218 | 287 | — |
| 130 | [`src/app/(frontend)/useAdminRoute.ts`](../src/app/(frontend)/useAdminRoute.ts) | X05 | — | 024 098 113 155 | — |
| 131 | [`src/app/(frontend)/useHydrated.ts`](../src/app/(frontend)/useHydrated.ts) | X05 | — | 022 117 | — |
| 132 | [`src/app/(payload)/Brand.tsx`](../src/app/(payload)/Brand.tsx) | X02 | — | 135 | — |
| 133 | [`src/app/(payload)/admin/[[...segments]]/not-found.tsx`](../src/app/(payload)/admin/[[...segments]]/not-found.tsx) | X02 | 135 242 | — | — |
| 134 | [`src/app/(payload)/admin/[[...segments]]/page.tsx`](../src/app/(payload)/admin/[[...segments]]/page.tsx) | X02 | 135 242 | — | — |
| 135 | [`src/app/(payload)/admin/importMap.js`](../src/app/(payload)/admin/importMap.js) | X02 | 132 | 133 134 139 | — |
| 136 | [`src/app/(payload)/api/[...slug]/route.ts`](../src/app/(payload)/api/[...slug]/route.ts) | X02 | 242 | — | — |
| 137 | [`src/app/(payload)/api/graphql-playground/route.ts`](../src/app/(payload)/api/graphql-playground/route.ts) | X02 | 242 | — | — |
| 138 | [`src/app/(payload)/api/graphql/route.ts`](../src/app/(payload)/api/graphql/route.ts) | X02 | 242 | — | — |
| 139 | [`src/app/(payload)/layout.tsx`](../src/app/(payload)/layout.tsx) | X02 | 135 242 | — | — |
| 140 | [`src/app/api/admin/categories/route.ts`](../src/app/api/admin/categories/route.ts) | O05 | 166 | 262 | — |
| 141 | [`src/app/api/admin/kbs/route.ts`](../src/app/api/admin/kbs/route.ts) | O07 | 166 | 262 | — |
| 142 | [`src/app/api/admin/orders/route.ts`](../src/app/api/admin/orders/route.ts) | O07 | 166 | 262 | — |
| 143 | [`src/app/api/admin/product-orders/refund/route.ts`](../src/app/api/admin/product-orders/refund/route.ts) | P05 | 166 | 262 | — |
| 144 | [`src/app/api/admin/reports/route.ts`](../src/app/api/admin/reports/route.ts) | O06 | 166 | 262 | — |
| 145 | [`src/app/api/admin/users/route.ts`](../src/app/api/admin/users/route.ts) | O07 | 166 | 262 | — |
| 146 | [`src/app/api/auth/social/[provider]/callback/route.ts`](../src/app/api/auth/social/[provider]/callback/route.ts) | I08 | 207 | 284 | — |
| 147 | [`src/app/api/auth/social/complete/route.ts`](../src/app/api/auth/social/complete/route.ts) | I08 | 207 | 284 | — |
| 148 | [`src/app/api/auth/social/start/route.ts`](../src/app/api/auth/social/start/route.ts) | I08 | 207 | 284 | — |
| 149 | [`src/app/api/internal/payments/reconcile/route.ts`](../src/app/api/internal/payments/reconcile/route.ts) | P06 | 221 | 268 | — |
| 150 | [`src/app/api/payments/airwallex/webhook/route.ts`](../src/app/api/payments/airwallex/webhook/route.ts) | P09 | 171 221 | 265 268 | — |
| 151 | [`src/app/api/v1/public/subsites/[...segments]/route.ts`](../src/app/api/v1/public/subsites/[...segments]/route.ts) | S04 S05 | 209 | 285 | — |
| 152 | [`src/app/api/v1/subsites/[[...segments]]/route.ts`](../src/app/api/v1/subsites/[[...segments]]/route.ts) | S04 S05 | 209 | 285 | — |
| 153 | [`src/app/api/v1/write/route.ts`](../src/app/api/v1/write/route.ts) | H07 | 184 196 | 177 289 | — |
| 154 | [`src/app/api/v2/[[...path]]/route.ts`](../src/app/api/v2/[[...path]]/route.ts) | H01 | 177 | 272 | — |
| 155 | [`src/app/global-error.tsx`](../src/app/global-error.tsx) | X05 | 098 130 | — | — |
| 156 | [`src/app/global-not-found.tsx`](../src/app/global-not-found.tsx) | X05 | 118 | — | — |
| 157 | [`src/app/robots.ts`](../src/app/robots.ts) | H04 | 205 | — | — |
| 158 | [`src/app/sitemap.ts`](../src/app/sitemap.ts) | R06 R08 | 111 183 184 205 | — | — |

## 实现与存储（84）

| 编号 | 文件 | 机会 | 依赖 | 被引用 | M |
|---|---|---|---|---|---|
| 159 | [`src/collections/Domain.ts`](../src/collections/Domain.ts) | X02 | 162 | 242 266 | — |
| 160 | [`src/collections/Media.ts`](../src/collections/Media.ts) | X02 | 162 | 242 266 | — |
| 161 | [`src/collections/Users.ts`](../src/collections/Users.ts) | X02 | 162 | 242 266 | — |
| 162 | [`src/collections/access.ts`](../src/collections/access.ts) | X02 | — | 159 160 161 | — |
| 163 | [`src/lib/account-api.ts`](../src/packages/http/responses.ts) | H02 H03 | 184 | 071 072 073 074 075 082 083 088 089 090 091 092 166 168 176 203 209 281 | — |
| 164 | [`src/lib/account-library.ts`](../src/packages/reading/library.ts) | R04 R05 | 184 241ᵗ | 035 178 260 261 268 281 | 272 |
| 165 | [`src/lib/account-orders.ts`](../src/packages/payments/reader.ts) | P07 | 184 241ᵗ | 037 083 178 | — |
| 166 | [`src/lib/admin-api.ts`](../src/packages/operations/http.ts) | O07 K06 | 163 168 180 184 186 205 | 140 141 142 143 144 145 173 | — |
| 167 | [`src/lib/admin-kbs.ts`](../src/packages/publishing/lib/admin.ts) | K01 K02 K03 K04 K05 K06 K07 K09 | 184 187ᵗ | 046 172 | — |
| 168 | [`src/lib/admin-moderation.ts`](../src/packages/operations/moderation.ts) | O05 O06 | 163 184 | 166 218 287 | — |
| 169 | [`src/lib/airwallex-client.ts`](../src/packages/airwallex/lib/client.ts) | P09 | 205 | 170 171 | — |
| 170 | [`src/lib/airwallex-events.ts`](../src/packages/airwallex/lib/events.ts) | P09 | 169 | 171 | — |
| 171 | [`src/lib/airwallex.ts`](../src/packages/airwallex/index.ts) | P09 | 169 170 | 124 150 186 198 200 221 265 268 281 | 279 281 |
| 172 | [`src/lib/api/admin-kbs.ts`](../src/packages/http/lib/admin-kbs.ts) | H01 H02 K01 K05 K06 | 167 176 | 173 | — |
| 173 | [`src/lib/api/admin.ts`](../src/packages/http/lib/admin.ts) | H01 K02 K07 O01 O02 O04 O06 O07 | 166 172 176 184 186 187 188 192 202 218 219 221 | 177 | — |
| 174 | [`src/lib/api/catalog.ts`](../src/packages/http/lib/catalog.ts) | H01 H04 R01 R05 R06 R07 R08 | 027 066 067 068 092 111 112 124 176 180 183 186 197 199 | 177 | — |
| 175 | [`src/lib/api/creator.ts`](../src/packages/http/lib/creator.ts) | H01 K01 K08 O02 | 091 112 176 184 186 187 188 | 177 | — |
| 176 | [`src/lib/api/http.ts`](../src/packages/http/lib/http.ts) | H01 H02 H03 | 163 180 241ᵗ | 172 173 174 175 177 178 | — |
| 177 | [`src/lib/api/index.ts`](../src/packages/http/index.ts) | H01 H02 H03 | 153 173 174 175 176 178 186 187 205 209 210 | 154 263 272 | — |
| 178 | [`src/lib/api/reader.ts`](../src/packages/http/lib/reader.ts) | H01 P07 P08 I03 I06 I09 R04 O06 | 072 073 075 082 088 090 100 164 165 176 180 186 189 191 194 196 197 218 219 221 | 177 | — |
| 179 | [`src/lib/auth-actions.ts`](../src/packages/identity/actions.ts) | I02 I03 I06 P08 | 180 189 195 196 197 | 030 116ᵗ 117 189ᵗ 273 280 | — |
| 180 | [`src/lib/auth.ts`](../src/packages/identity/session.ts) | I01 | 184 196 241ᵗ | 016 018 027 035 037 039 041 042 044 046 052 055 072 073 083 088 089 090 091 095 100 102 104 105 114 115 119 120 123 126 127 129 166 174 176 178 179 183 186 187 188 189 199 202 207 209 218 219 221 273 | 260 261 262 263 264 267 268 269 270 271 272 279 280 281 283 284 285 |
| 181 | [`src/lib/avatar.ts`](../src/packages/avatars/server.ts) | I09 | 184 240 | 041 088 195 | — |
| 182 | [`src/lib/catalog-cache.ts`](../src/lib/catalog-cache.ts) | X00 | — | — | — |
| 183 | [`src/lib/catalog.ts`](../src/packages/reading/catalog.ts) | R01 R02 R03 R04 R05 R06 | 180 184 197 241ᵗ | 027 066 097 104 126 158 174 199 260 | 270 279 |
| 184 | [`src/lib/cms.ts`](../src/packages/storage/server.ts) | X01 | 242 | 010 017 027 046 055 067 088 091 100 153 158 163 164 165 166 167 168 173 175 180 181 183 186 187 188 189 191 192 193 195 197 198 199 202 204 206 207 211 218 219 221 269 277 | 260 261 262 263 264 267 268 270 271 272 273 280 281 283 284 285 287 289 |
| 185 | [`src/lib/cn.ts`](../src/lib/cn.ts) | X00 | — | 012 014 016 017 018 019 020 022 025 029 030 035 037 039 041 044 046 049 051 055 096 097 101 102 103 104 108 114 117 120 121 122 129 | — |
| 186 | [`src/lib/commerce.ts`](../src/packages/payments/orders.ts) | P01 P02 P03 P04 P05 P06 P07 P08 P09 P10 | 112 171 180 184 193 196 197 221 241ᵗ | 015 037 042 044 049 072 082 095 123 124 126 166 173 174 175 177 178 198 221 268 281 | 261 262 264 279 |
| 187 | [`src/lib/creator.ts`](../src/packages/publishing/author.ts) | K01 K02 K03 K04 K07 K08 K09 O03 | 112 180 184 196 241ᵗ | 013 014 017 019 021 042 091 167ᵗ 173 175 177 269 | 264 |
| 188 | [`src/lib/earnings.ts`](../src/packages/earnings/statement.ts) | O02 O03 | 180 184 | 015 016 025 044 173 175 271 | — |
| 189 | [`src/lib/email-flow.ts`](../src/packages/verification/email.ts) | I06 I07 | 112 179ᵗ 180 184 190 191 195 196 204 205 220 | 116 178 179 | 272 |
| 190 | [`src/lib/email-provider.ts`](../src/packages/verification/channels.ts) | I06 I07 | 196 204 205 | 041 115 127 189 191 280 | — |
| 191 | [`src/lib/email-verification.ts`](../src/packages/verification/lib/codes.ts) | I06 I07 | 112 184 190 196 205 | 178 189 | — |
| 192 | [`src/lib/governance.ts`](../src/packages/operations/governance.ts) | O03 O04 | 184 | 042 173 | — |
| 193 | [`src/lib/guest.ts`](../src/packages/guest-orders/buyer.ts) | P08 I05 | 184 196 | 186 204 273 | 268 |
| 194 | [`src/lib/identity-http.ts`](../src/packages/identity/http.ts) | I02 I03 H02 | 195 205 | 061 062 090 178 | — |
| 195 | [`src/lib/identity-operations.ts`](../src/packages/identity/login.ts) | I02 I03 I04 I05 | 181 184 196 241ᵗ | 090 179 189 194 206 273 | 284 |
| 196 | [`src/lib/identity.ts`](../src/packages/identity/addresses.ts) | I04 I05 | — | 010 041 095 104 114 115 127 153 178 179 180 186 187 189 190 191 193 195 197 204 206 207 208 273 280 | — |
| 197 | [`src/lib/order-proof.ts`](../src/packages/guest-orders/proof.ts) | P08 I05 | 184 196 241ᵗ | 104 174 178 179 183 186 199 268 | 260 273 |
| 198 | [`src/lib/payment-retries.ts`](../src/packages/payments/lib/retries.ts) | P03 P04 P06 | 171 184 186 | 221 | — |
| 199 | [`src/lib/reading.ts`](../src/packages/reading/note.ts) | R02 R03 R04 R05 | 180 183 184 197 241ᵗ | 076 100 102 174 218 260 | 272 |
| 200 | [`src/lib/reconciliation-airwallex.ts`](../src/packages/reconciliation/lib/channel.ts) | O01 | 171 | 051 201ᵗ 202 283 | — |
| 201 | [`src/lib/reconciliation-compare.ts`](../src/packages/reconciliation/lib/compare.ts) | O01 | 200ᵗ | 202 | — |
| 202 | [`src/lib/reconciliation.ts`](../src/packages/reconciliation/report.ts) | O01 | 180 184 200 201 | 050 051 173 281 283 | — |
| 203 | [`src/lib/retired-api.ts`](../src/packages/http/retired.ts) | H06 | 163 | 056 057 058 059 060 063 064 065 069 073 077 078 079 080 081 084 085 086 087 093 094 | — |
| 204 | [`src/lib/sandbox-recovery.ts`](../src/packages/verification/sandbox.ts) | I07 | 184 193 196 205 | 127 189 190 273 | — |
| 205 | [`src/lib/site-origin.ts`](../src/packages/http/origin.ts) | H04 | — | 067 072 073 082 088 097 102 104 105 107 120 125 157 158 166 169 177 189 190 191 194 204 207 208 209 | — |
| 206 | [`src/lib/social-accounts.ts`](../src/packages/social/accounts.ts) | I08 | 112 184 195 196 208 | 114 207 284 | — |
| 207 | [`src/lib/social-http.ts`](../src/packages/social/login.ts) | I08 | 112 180 184 196 205 206 208 | 114 146 147 148 284 | — |
| 208 | [`src/lib/social-provider.ts`](../src/packages/social/provider.ts) | I08 | 196 205 | 114 206 207 284 | — |
| 209 | [`src/lib/subsite-api/http.ts`](../src/packages/subsites/http.ts) | S01 S04 S05 | 163 180 205 210 211 215ᵗ | 151 152 177 | — |
| 210 | [`src/lib/subsite-api/schemas.ts`](../src/packages/subsites/lib/schemas.ts) | S01 S04 S05 | — | 177 209 | — |
| 211 | [`src/lib/subsites/api-service.ts`](../src/packages/subsites/create.ts) | S01 S05 | 184 212 215 | 209 | 285 |
| 212 | [`src/lib/subsites/d1-repository.ts`](../src/packages/subsites/lib/d1-repository.ts) | S01 S02 S03 S04 S05 | 213 214ᵗ 215 217ᵗ | 211 286 | — |
| 213 | [`src/lib/subsites/domain.ts`](../src/packages/subsites/lib/domain.ts) | S01 S02 S03 | 214ᵗ 216 217ᵗ | 212 | — |
| 214 | [`src/lib/subsites/repository.ts`](../src/packages/subsites/lib/repository.ts) | S01 S05 | 217ᵗ | 212ᵗ 213ᵗ 215ᵗ 285ᵗ | — |
| 215 | [`src/lib/subsites/service.ts`](../src/packages/subsites/lib/service.ts) | S01 S02 S03 S04 S05 | 214ᵗ 217ᵗ | 209ᵗ 211 212 285 286 | — |
| 216 | [`src/lib/subsites/subsite-draft.ts`](../src/packages/subsites/lib/subsite-draft.ts) | S02 | — | 213 | — |
| 217 | [`src/lib/subsites/types.ts`](../src/packages/subsites/lib/types.ts) | S01 S05 | — | 212ᵗ 213ᵗ 214ᵗ 215ᵗ | — |
| 218 | [`src/lib/support.ts`](../src/packages/operations/support.ts) | O06 | 168 180 184 199 | 052 128 129 173 178 287 | — |
| 219 | [`src/lib/transaction-history.ts`](../src/packages/payments/history.ts) | P05 P06 P07 | 180 184 221ᵗ | 173 178 221 | — |
| 220 | [`src/lib/transaction-log.ts`](../src/packages/telemetry/events.ts) | P10 H05 | — | 037 042 072 075 082 095 123 124 125 126 189 | — |
| 221 | [`src/lib/transactions.ts`](../src/packages/payments/process.ts) | P01 P02 P03 P04 P05 P06 P07 P08 P09 P10 | 171 180 184 186 198 219 | 037 042 049 124 125 149 150 173 178 186 219ᵗ 268 281 | 264 272 279 |
| 222 | [`src/migrations/20260918_151419_initial.ts`](../src/migrations/20260918_151419_initial.ts) | X02 | — | 239 | — |
| 223 | [`src/migrations/20261214_095900_domain.ts`](../src/migrations/20261214_095900_domain.ts) | X02 | — | 239 | — |
| 224 | [`src/migrations/20261214_100001_subsites.ts`](../src/migrations/20261214_100001_subsites.ts) | X02 | — | 239 286 | — |
| 225 | [`src/migrations/20261214_101500_site_apis.ts`](../src/migrations/20261214_101500_site_apis.ts) | X02 | — | 239 287 | — |
| 226 | [`src/migrations/20261214_120000_comments.ts`](../src/migrations/20261214_120000_comments.ts) | X02 | — | 239 | — |
| 227 | [`src/migrations/20261216_160000_transactions.ts`](../src/migrations/20261216_160000_transactions.ts) | X02 | — | 239 268 | — |
| 228 | [`src/migrations/20261217_010000_phone.ts`](../src/migrations/20261217_010000_phone.ts) | X02 | — | 239 | — |
| 229 | [`src/migrations/20261217_020000_retries.ts`](../src/migrations/20261217_020000_retries.ts) | X02 | — | 239 268 | — |
| 230 | [`src/migrations/20261217_030000_reconciliation.ts`](../src/migrations/20261217_030000_reconciliation.ts) | X02 | — | 239 283 | — |
| 231 | [`src/migrations/20261217_040000_support.ts`](../src/migrations/20261217_040000_support.ts) | X02 | — | 239 287 | — |
| 232 | [`src/migrations/20261217_050000_revenue.ts`](../src/migrations/20261217_050000_revenue.ts) | X02 | — | 239 | — |
| 233 | [`src/migrations/20261218_010000_email.ts`](../src/migrations/20261218_010000_email.ts) | X02 | — | 239 280 | — |
| 234 | [`src/migrations/20261218_020000_social.ts`](../src/migrations/20261218_020000_social.ts) | X02 | — | 239 284 | — |
| 235 | [`src/migrations/20261218_030000_airwallex.ts`](../src/migrations/20261218_030000_airwallex.ts) | X02 | — | 239 268 | — |
| 236 | [`src/migrations/20261218_040000_channel.ts`](../src/migrations/20261218_040000_channel.ts) | X02 | — | 239 268 | — |
| 237 | [`src/migrations/20261218_050000_reconciliation.ts`](../src/migrations/20261218_050000_reconciliation.ts) | X02 | — | 239 283 | — |
| 238 | [`src/migrations/20261218_060000_kb_sections.ts`](../src/migrations/20261218_060000_kb_sections.ts) | X02 | — | 239 263 | — |
| 239 | [`src/migrations/index.ts`](../src/migrations/index.ts) | X02 | 222 223 224 225 226 227 228 229 230 231 232 233 234 235 236 237 238 | 263 271 278 280 281 | — |
| 240 | [`src/modules/raster-upload.ts`](../src/packages/avatars/raster.ts) | I09 | — | 181 282 | — |
| 241 | [`src/payload-types.ts`](../src/payload-types.ts) | X02 | — | 009ᵗ 021ᵗ 024ᵗ 027ᵗ 091ᵗ 117ᵗ 164ᵗ 165ᵗ 176ᵗ 180ᵗ 183ᵗ 186ᵗ 187ᵗ 195ᵗ 197ᵗ 199ᵗ 260ᵗ 269ᵗ | — |
| 242 | [`src/payload.config.ts`](../src/payload.config.ts) | X01 X02 | 159 160 161 | 133 134 136 137 138 139 184 277 | — |

## 测试及夹具（47）

| 编号 | 文件 | 机会 | 依赖 | 被引用 | M |
|---|---|---|---|---|---|
| 243 | [`tests/e2e/account.e2e.spec.ts`](../tests/e2e/account.e2e.spec.ts) | P07 R04 I03 H03 T | 259 | — | — |
| 244 | [`tests/e2e/admin-kbs.e2e.spec.ts`](../tests/e2e/admin-kbs.e2e.spec.ts) | K01–K09 T | 259 | — | — |
| 245 | [`tests/e2e/admin.e2e.spec.ts`](../tests/e2e/admin.e2e.spec.ts) | K02 O03 O04 T | 258 259 | — | — |
| 246 | [`tests/e2e/avatar.e2e.spec.ts`](../tests/e2e/avatar.e2e.spec.ts) | I09 T | 256 258 259 | — | — |
| 247 | [`tests/e2e/buyer-journey.e2e.spec.ts`](../tests/e2e/buyer-journey.e2e.spec.ts) | P01–P05 T | 257 258 259 | — | — |
| 248 | [`tests/e2e/categories.e2e.spec.ts`](../tests/e2e/categories.e2e.spec.ts) | O05 T | 259 | — | — |
| 249 | [`tests/e2e/commerce.e2e.spec.ts`](../tests/e2e/commerce.e2e.spec.ts) | P01–P10 T | 257 258 259 | — | — |
| 250 | [`tests/e2e/frontend.e2e.spec.ts`](../tests/e2e/frontend.e2e.spec.ts) | R01–R08 T | 257 | — | — |
| 251 | [`tests/e2e/governance.e2e.spec.ts`](../tests/e2e/governance.e2e.spec.ts) | O04 P05 T | 257 258 259 | — | — |
| 252 | [`tests/e2e/layout.e2e.spec.ts`](../tests/e2e/layout.e2e.spec.ts) | X05 X06 T | 259 | — | — |
| 253 | [`tests/e2e/phone.e2e.spec.ts`](../tests/e2e/phone.e2e.spec.ts) | I06 I07 T | 259 | — | — |
| 254 | [`tests/e2e/recovery.e2e.spec.ts`](../tests/e2e/recovery.e2e.spec.ts) | I06 I07 T | 259 | — | — |
| 255 | [`tests/e2e/subsite.e2e.spec.ts`](../tests/e2e/subsite.e2e.spec.ts) | S01–S05 T | 259 | — | — |
| 256 | [`tests/helpers/avatar.ts`](../tests/helpers/avatar.ts) | I09 T | — | 246 267 277 282 | — |
| 257 | [`tests/helpers/catalog.ts`](../tests/helpers/catalog.ts) | X04 T | — | 247 249 250 251 | — |
| 258 | [`tests/helpers/confirm.ts`](../tests/helpers/confirm.ts) | X04 T | — | 245 246 247 249 251 | — |
| 259 | [`tests/helpers/login.ts`](../tests/helpers/login.ts) | X04 T | — | 243 244 245 246 247 248 249 251 252 253 254 255 | — |
| 260 | [`tests/int/access.int.spec.ts`](../tests/int/access.int.spec.ts) | R01–R05 T | 076 100 104 164 183 199 241ᵗ | — | — |
| 261 | [`tests/int/account.int.spec.ts`](../tests/int/account.int.spec.ts) | P07 R04 I03 H03 T | 070 071 075 082 083 089 092 164 | — | — |
| 262 | [`tests/int/admin-api.int.spec.ts`](../tests/int/admin-api.int.spec.ts) | O05–O07 T | 140 141 142 143 144 145 | — | — |
| 263 | [`tests/int/admin-kbs.int.spec.ts`](../tests/int/admin-kbs.int.spec.ts) | K01–K09 T | 177 238 239 | — | — |
| 264 | [`tests/int/admin.int.spec.ts`](../tests/int/admin.int.spec.ts) | K02 O03 O04 T | 042 | — | — |
| 265 | [`tests/int/airwallex.int.spec.ts`](../tests/int/airwallex.int.spec.ts) | P09 T | 150 171 | — | — |
| 266 | [`tests/int/api.int.spec.ts`](../tests/int/api.int.spec.ts) | H02 H06 X02 T | 159 160 161 | — | — |
| 267 | [`tests/int/avatar.int.spec.ts`](../tests/int/avatar.int.spec.ts) | I09 T | 088 256 | — | — |
| 268 | [`tests/int/commerce.int.spec.ts`](../tests/int/commerce.int.spec.ts) | P01–P10 T | 072 112 149 150 164 171 186 197 221 227 229 235 236 | — | — |
| 269 | [`tests/int/creator.int.spec.ts`](../tests/int/creator.int.spec.ts) | K01–K08 T | 091 112 184 187 241ᵗ | — | — |
| 270 | [`tests/int/discovery.int.spec.ts`](../tests/int/discovery.int.spec.ts) | R06–R08 T | 027 067 068 120 | — | — |
| 271 | [`tests/int/earnings.int.spec.ts`](../tests/int/earnings.int.spec.ts) | O02 O03 T | 188 239 | — | — |
| 272 | [`tests/int/hono.int.spec.ts`](../tests/int/hono.int.spec.ts) | H01 H02 T | 112 154 177 | — | — |
| 273 | [`tests/int/identity.int.spec.ts`](../tests/int/identity.int.spec.ts) | I01–I05 T | 061 062 090 116 179 180 193 195 196 204 | — | — |
| 274 | [`tests/int/legal.int.spec.ts`](../tests/int/legal.int.spec.ts) | H04 T | 107 110 111 112 | — | — |
| 275 | [`tests/int/loginAttempts.int.spec.ts`](../tests/int/loginAttempts.int.spec.ts) | I02 T | — | — | — |
| 276 | [`tests/int/maintenance.int.spec.ts`](../tests/int/maintenance.int.spec.ts) | X04 T | — | — | — |
| 277 | [`tests/int/media.int.spec.ts`](../tests/int/media.int.spec.ts) | X02 I09 T | 184 242 256 | — | — |
| 278 | [`tests/int/operations.int.spec.ts`](../tests/int/operations.int.spec.ts) | X03 T | 006 007 239 | — | — |
| 279 | [`tests/int/payment-pages.int.spec.ts`](../tests/int/payment-pages.int.spec.ts) | P10 X05 T | 072 073 084 095 123 126 | — | — |
| 280 | [`tests/int/phone.int.spec.ts`](../tests/int/phone.int.spec.ts) | I06 I07 T | 112 116 179 190 196 233 239 | — | — |
| 281 | [`tests/int/pilot-acceptance.int.spec.ts`](../tests/int/pilot-acceptance.int.spec.ts) | P06 H03 X03 T | 007 084 163 164 171 186 202 221 239 | — | — |
| 282 | [`tests/int/raster-upload.int.spec.ts`](../tests/int/raster-upload.int.spec.ts) | I09 T | 240 256 | — | — |
| 283 | [`tests/int/reconciliation.int.spec.ts`](../tests/int/reconciliation.int.spec.ts) | O01 T | 050 051 200 202 230 237 | — | — |
| 284 | [`tests/int/social.int.spec.ts`](../tests/int/social.int.spec.ts) | I08 T | 112 146 147 148 206 207 208 234 | — | — |
| 285 | [`tests/int/subsite-api.int.spec.ts`](../tests/int/subsite-api.int.spec.ts) | S04 S05 T | 151 152 214ᵗ 215 | — | — |
| 286 | [`tests/int/subsite-domain.int.spec.ts`](../tests/int/subsite-domain.int.spec.ts) | S01–S03 T | 212 215 224 | — | — |
| 287 | [`tests/int/support.int.spec.ts`](../tests/int/support.int.spec.ts) | O06 T | 052 129 168 218 225 231 | — | — |
| 288 | [`tests/int/theme.int.spec.ts`](../tests/int/theme.int.spec.ts) | X05 T | 106 | — | — |
| 289 | [`tests/int/write-api.int.spec.ts`](../tests/int/write-api.int.spec.ts) | H07 T | 153 | — | — |

## 脚本及根配置（13）

| 编号 | 文件 | 机会 | 依赖 | 被引用 | M |
|---|---|---|---|---|---|
| 001 | [`cloudflare-env.d.ts`](../cloudflare-env.d.ts) | X02 | — | — | — |
| 002 | [`eslint.config.mjs`](../eslint.config.mjs) | X00 | — | — | — |
| 003 | [`next.config.ts`](../next.config.ts) | X00 | — | — | — |
| 004 | [`open-next.config.ts`](../open-next.config.ts) | X00 | — | — | — |
| 005 | [`playwright.config.ts`](../playwright.config.ts) | X00 | — | — | — |
| 006 | [`scripts/ops-recovery.mjs`](../scripts/ops-recovery.mjs) | X03 | — | 278 | — |
| 007 | [`scripts/ops-release.mjs`](../scripts/ops-release.mjs) | X03 | — | 278 281 | — |
| 008 | [`scripts/probe-r2-upload.mjs`](../scripts/probe-r2-upload.mjs) | X04 | — | — | — |
| 009 | [`scripts/seed-content.ts`](../scripts/seed-content.ts) | X04 | 241ᵗ | 010 | — |
| 010 | [`scripts/seed.ts`](../scripts/seed.ts) | X04 | 009 184 196 | — | — |
| 011 | [`scripts/verify-preview.mjs`](../scripts/verify-preview.mjs) | X04 | — | — | — |
| 290 | [`vitest.config.mts`](../vitest.config.mts) | X00 | — | — | — |
| 291 | [`vitest.setup.ts`](../vitest.setup.ts) | X00 | — | — | — |

## 补查的非脚本文件

以下内容影响接口约定或验证流程，未计入 291 个文件的导入统计。

- X05 [`public/theme.css`](../public/theme.css)
- X03 [`scripts/release-cloudflare.sh`](../scripts/release-cloudflare.sh)
- X04 [`scripts/wf-check.sh`](../scripts/wf-check.sh)
- X04 [`scripts/wf-run.sh`](../scripts/wf-run.sh)
- X04 [`scripts/wf-ubuntu.sh`](../scripts/wf-ubuntu.sh)
- X04 [`scripts/wf-worker.sh`](../scripts/wf-worker.sh)
- X05 [`src/app/(frontend)/(creator)/creator.module.css`](../src/app/(frontend)/(creator)/creator.module.css)
- X05 [`src/app/(frontend)/_discovery/discovery.module.css`](../src/app/(frontend)/_discovery/discovery.module.css)
- X05 [`src/app/(frontend)/_identity/identity.module.css`](../src/app/(frontend)/_identity/identity.module.css)
- X05 [`src/app/(frontend)/account/account.module.css`](../src/app/(frontend)/account/account.module.css)
- X05 [`src/app/(frontend)/admin/kbs/[id]/manage.module.css`](../src/app/(frontend)/admin/kbs/[id]/manage.module.css)
- X05 [`src/app/(frontend)/admin/workspace.module.css`](../src/app/(frontend)/admin/workspace.module.css)
- X05 [`src/app/(frontend)/creator-profile/[username]/profile.module.css`](../src/app/(frontend)/creator-profile/[username]/profile.module.css)
- X05 [`src/app/(frontend)/earnings.module.css`](../src/app/(frontend)/earnings.module.css)
- X05 [`src/app/(frontend)/kb-note/[id]/reading.module.css`](../src/app/(frontend)/kb-note/[id]/reading.module.css)
- X05 [`src/app/(frontend)/kb-profile/[id]/profile.module.css`](../src/app/(frontend)/kb-profile/[id]/profile.module.css)
- X05 [`src/app/(frontend)/legal/legal.module.css`](../src/app/(frontend)/legal/legal.module.css)
- X05 [`src/app/(frontend)/payment/payment.module.css`](../src/app/(frontend)/payment/payment.module.css)
- X05 [`src/app/(frontend)/styles.css`](../src/app/(frontend)/styles.css)
- X05 [`src/app/(frontend)/support/support.module.css`](../src/app/(frontend)/support/support.module.css)
- X05 [`src/app/(payload)/custom.scss`](../src/app/(payload)/custom.scss)
- X02 [`src/migrations/20260918_151419_initial.json`](../src/migrations/20260918_151419_initial.json)
- X02 [`src/migrations/20261214_095900_domain.json`](../src/migrations/20261214_095900_domain.json)
- X02 [`src/migrations/20261214_100001_subsites.json`](../src/migrations/20261214_100001_subsites.json)

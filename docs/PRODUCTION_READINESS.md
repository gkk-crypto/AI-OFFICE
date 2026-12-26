# AI OFFICE — Production Readiness

Current strategy: hybrid digital-services office for individual customers. AI prepares each deliverable; an administrator reviews and approves it before delivery.

## Implemented in the repair branch

- Arabic customer storefront at `/` with a server-provided service catalog.
- Individual service request intake at `POST /api/public/orders`.
- Server-controlled prices; browser-supplied price values are ignored.
- Customer requests are created as unpaid and are not executed automatically.
- Administrator login page at `/admin-login.html`.
- HttpOnly, SameSite=Lax administrator session cookie, signed with `ADMIN_SESSION_SECRET`.
- Login attempt throttling and protected order-management APIs.
- Existing dashboard retained at `/admin.html`, behind the login route.
- AI execution requires confirmed payment.
- Delivery requires confirmed payment, passed AI quality review, and explicit administrator approval.
- Revenue metric counts paid orders only.
- CI smoke tests cover storefront intake, server-side pricing, authentication, order CRUD, payment gating, quality guard, and safe AI-not-configured failure.

## Production blockers

1. **Payment collection is not integrated.** The current storefront records unpaid requests only. There is no verified card/Mada/Apple Pay checkout, payment webhook, or automatic reconciliation. Do not mark orders paid except after independently confirming funds were received.
2. **Durable storage is not configured.** Orders and uploaded files use local filesystem JSON storage. The current Render Free service has ephemeral storage; configure a durable database/object store or an appropriate persistent disk before accepting real customer records or files.
3. **OpenAI credentials and model access are not verified.** Set a valid `OPENAI_API_KEY` and an `OPENAI_MODEL` identifier available to the API account. CI intentionally tests without an API key and expects a safe failure.
4. **Administrator secrets must be configured in Render.** Set a unique strong `ADMIN_PASSWORD` and a random `ADMIN_SESSION_SECRET` of at least 32 characters. Never commit either value to Git.
5. **Service scope and prices are provisional.** Confirm final scope, delivery times, revision limits, refund terms, and prices before advertising.
6. **Privacy and legal pages are not complete.** Add privacy policy, terms of service, refund/cancellation policy, and customer-data retention rules before launch.

## Deployment policy

- This branch is a repair and development candidate, not approved for production.
- Do not merge into `main` or deploy until every blocker above is resolved and verified.
- Do not change the existing production Render service or its environment variables during this development phase.

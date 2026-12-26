# AI OFFICE — Production Readiness

This branch is a repair candidate. It is not approved for production deployment yet.

## Completed in this branch

- Restored the last known-good application baseline before the broken main-branch change.
- Added the missing order reader and atomic JSON file replacement.
- Moved OpenAI requests to the Responses API.
- Set `gpt-6-luna` as the default model; the deployed environment must be checked separately.
- Added role-specific instructions for the existing AI employee categories.
- Added an independent automated quality-review step after generation.
- Blocked direct completion/delivery status changes unless the order is in review, the automated quality check passes, and an explicit human approval flag is supplied.
- Prevented manual quality-score changes.
- Added CI syntax and API smoke tests.
- Added configurable `DATA_DIR` for a future persistent storage mount.

## Production blockers that remain

1. **Admin authentication is implemented in the repair branch but not configured in production.** Dashboard, order-reading, payment, quality, execution, and delivery APIs require HTTP Basic Authentication over HTTPS. Configure strong `ADMIN_USERNAME` and `ADMIN_PASSWORD` values in Render before deploying. The public customer order-creation endpoint remains open by design. Add rate limiting and an audited admin-user/session system before broader multi-user use.
2. **Data durability is not configured.** Orders and uploaded files are stored on the local filesystem. The current Render service is Free; Render documents that Free web services have an ephemeral filesystem and cannot attach persistent disks. A paid persistent disk or a managed database/object-storage design is required before real use. If a persistent disk is selected, configure `DATA_DIR` to its mount path.
3. **OpenAI production credentials/model are not verified by this branch's tests.** CI deliberately runs without an API key and verifies safe failure. The Render environment currently needs `OPENAI_MODEL=gpt-6-luna` rather than the previously observed retired `gpt-5-mini`; verify the account's API access and billing before enabling live generation.
4. **Salla integration was not located in the reviewed repository files.** No Salla webhook, order synchronization, or payment callback is claimed to exist.
5. **Human approval remains an explicit workflow gate.** Delivery requires a passed independent quality review plus the authenticated admin API path; retain a manual approval action in the dashboard and test it end-to-end before real customer delivery.

## Deployment policy

- Do not merge this branch into `main` or deploy it to the production Render service until the blockers above are addressed.
- Do not change production environment variables or enable auto-deploy as part of this repair branch.
- CI tests cover server syntax, health, order creation/deletion, AI-not-configured behavior, and delivery/quality bypass guards. They do not prove live OpenAI connectivity, Salla integration, durable storage, or production security.

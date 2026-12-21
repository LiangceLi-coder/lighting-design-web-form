# Lighting Design API

Run `npm ci` from this directory with Node 22 or newer. `npm test` exercises the HTTP routes with synthetic data and local Salesforce doubles. It does not log in to Salesforce. In `Client` run `npm ci`, `npm test`, `npm run lint` and `npm run build`.

## Runtime configuration

Configure secrets in the backend environment only. Never put secrets in the web build, logs or source control.

- Prefer an approved Salesforce external client app configured for OAuth client credentials. Set `SALESFORCE_CLIENT_ID`, `SALESFORCE_CLIENT_SECRET` and the org's HTTPS My Domain origin in `SALESFORCE_INSTANCE_URL`. Use a dedicated integration user with access to the required records and fields. If either OAuth credential is present the server requires both.
- For the existing password integration, leave both OAuth keys unset. Set `SALESFORCE_LOGIN_URL`, `SALESFORCE_USERNAME` and `SALESFORCE_PASSWORD`, with `SALESFORCE_SECURITY_TOKEN` separately when required by the org. SOAP sign-in is a transitional path. Do not disable MFA. If Salesforce rejects sign-in, check Login History for the integration user, account status and API login policies before retrying. Rejected logins are paused for 15 minutes per process. A new deployment reloads configuration.
- Set `SALESFORCE_CASE_RECORD_TYPE_ID` to the Lighting Design Case type for the destination org. The existing deployment's value is the default. Check that the integration user can create Cases, Opportunities and ContentVersions and read Opportunities and Product_ATP__c.
- `CLIENT_ORIGIN` is a comma-separated list of allowed browser origins. The existing Netlify site and the local Vite origin are the defaults. The client accepts `VITE_API_BASE_URL` at build time and defaults to localhost port 4000 in development and the existing Render service in production.
- CORS is not user authentication. Before general rollout, restrict the internal portal and its API to approved staff through the organisation's identity provider. Opportunity names and product data are internal.

## Deployment checks

Run `npm run check:salesforce` only with the intended org configured. It reads metadata and runs two small queries without printing any records. No record is created. Check the production read routes after deployment. Use a Salesforce sandbox with notifications isolated to test actual writes.

In the sandbox, try a standalone Case, a link to an existing Opportunity and a new Opportunity. Verify the Case record type, products, LDR details and attached files. A failed composite creation should leave neither record. A failed drawing upload after Case creation should show the existing Case ID and the names of the affected files. Check those files on the existing Case before attaching any missing files. Do not submit a duplicate Case.

The server uses temporary disk files and streams up to five 50 MiB drawings individually to Salesforce. Check the hosting plan's request size limit, available scratch space and upstream timeouts before routing large uploads through a proxy.

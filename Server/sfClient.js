const jsforce = require("jsforce");

const API_VERSION = "64.0";
const LOGIN_BACKOFF_MS = 15 * 60_000;

function authError(code) {
  const error = new Error("Salesforce authentication is unavailable");
  error.code = code;
  error.authFailure = true;
  return error;
}

async function authenticate(env, sf) {
  const clientId = env.SALESFORCE_CLIENT_ID?.trim();
  const clientSecret = env.SALESFORCE_CLIENT_SECRET;
  if (clientId || clientSecret) {
    // Never fall back to someone's password when OAuth is misconfigured.
    const domain = env.SALESFORCE_INSTANCE_URL?.trim().replace(/\/$/, "");
    if (!clientId || !clientSecret || !/^https:\/\/[a-z0-9.-]+\.my\.salesforce\.com$/i.test(domain)) {
      throw authError("OAUTH_CONFIGURATION");
    }
    const oauth = new sf.OAuth2({ loginUrl: domain, clientId, clientSecret });
    const token = await oauth.requestToken({ grant_type: "client_credentials" });
    if (!token.access_token || !token.instance_url) throw authError("INVALID_TOKEN_RESPONSE");
    return new sf.Connection({
      version: API_VERSION, instanceUrl: token.instance_url, accessToken: token.access_token,
    });
  }

  const username = env.SALESFORCE_USERNAME?.trim();
  const password = env.SALESFORCE_PASSWORD;
  const securityToken = env.SALESFORCE_SECURITY_TOKEN?.trim() || "";
  if (!username || !password) throw authError("MISSING_CREDENTIALS");
  const conn = new sf.Connection({
    version: API_VERSION,
    loginUrl: env.SALESFORCE_LOGIN_URL || env.SF_LOGIN_URL || "https://login.salesforce.com",
  });
  await conn.login(username, password + securityToken);
  // Keep both auth modes under the same session/backoff policy. No automatic
  // password login or blind retry of a write after an expired session.
  return new sf.Connection({
    version: API_VERSION, instanceUrl: conn.instanceUrl, accessToken: conn.accessToken,
  });
}

function createSession(env = process.env, sf = jsforce, now = Date.now) {
  let connected;
  let pending;
  let retryAfter = 0;
  async function getSFConnection() {
    if (connected) return connected;
    if (now() < retryAfter) throw authError("LOGIN_COOLDOWN");
    if (!pending) {
      pending = authenticate(env, sf)
        .then((conn) => (connected = conn))
        .catch((error) => {
          const reason = [error.errorCode, error.code, error.name, error.message].join(" ");
          const rejected = reason.match(/INVALID_LOGIN|INVALID_CLIENT|INVALID_GRANT|INSUFFICIENT_ACCESS|LOCKED|INACTIVE|INVALID_APP|AUTHENTICATION_FAILURE|UNSUPPORTED_GRANT_TYPE|PASSWORD HAS EXPIRED/i);
          if (error.authFailure || rejected) {
            retryAfter = now() + LOGIN_BACKOFF_MS;
          }
          const code = rejected?.[0].toUpperCase().replaceAll(" ", "_") || error.errorCode || error.code || error.name;
          throw authError(/^[A-Z_]{3,50}$/i.test(code) ? code : "LOGIN_FAILED");
        })
        .finally(() => { pending = undefined; });
    }
    return pending;
  }

  async function withConnection(action, { readOnly = false } = {}) {
    const conn = await getSFConnection();
    try {
      return await action(conn);
    } catch (error) {
      if ((error.errorCode || error.code) !== "INVALID_SESSION_ID") throw error;
      if (connected === conn) connected = undefined;
      if (readOnly) return withConnection(action);
      throw authError("INVALID_SESSION_ID");
    }
  }

  return { getSFConnection, withConnection };
}

module.exports = { createSession, ...createSession() };

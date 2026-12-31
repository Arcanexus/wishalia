import { isTimeZone } from "@wishalia/domain";
import { LOCALES } from "@wishalia/i18n";
import { z } from "zod";

/**
 * The whole configuration comes from environment variables (12-factor): the Helm chart sets them,
 * secrets included, through a ConfigMap and a Secret. Nothing is hard-coded.
 */
const optional = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined);

const commaList = z
  .string()
  .optional()
  .transform((value) =>
    (value ?? "")
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );

const base = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /** Display name of the product, so that the code never depends on the final brand. */
  APP_NAME: z.string().min(1).default("Wishalia"),
  /** The language when nothing else says (docs/i18n.md): a code of LOCALES, French by default. */
  DEFAULT_LOCALE: z.enum(LOCALES).default("fr"),
  /**
   * The time zone whose midnight ends an event's day (docs/events.md): the secret lifts by itself at
   * that midnight, at the end of the delay. An IANA name, UTC by default.
   */
  TIME_ZONE: z.string().trim().default("UTC").refine(isTimeZone, "an IANA time zone, like Europe/Paris"),
  /** Port of the Prometheus /metrics endpoint, never published by the ingress. 0 turns it off. */
  METRICS_PORT: z.coerce.number().int().min(0).max(65535).default(0),
  /** Version shown in /healthz, given by the CI from the image tag. */
  APP_VERSION: z.string().default("dev"),

  /** postgres://user:password@host:5432/database (Secret). */
  DATABASE_URL: optional,
  /** Public URLs of the two frontends, set by the chart from hosts.*. */
  APP_ORIGIN: z.url().default("http://localhost:3003"),
  PUBLIC_ORIGIN: z.url().default("http://localhost:3002"),
  /**
   * Parent domain of the two hosts (wishalia.example.com), so that one session works on both.
   * Unset: the session cookie stays on the management host.
   */
  COOKIE_DOMAIN: optional,

  /** Signs the session cookies and encrypts the OAuth tokens: 32 characters or more (Secret). */
  AUTH_SECRET: optional,
  /**
   * Invitation only: the emails allowed to create an account by themselves, the owners. Everyone
   * else joins through an invitation.
   */
  OWNER_EMAILS: commaList,
  /** OIDC provider of the owners (Authelia, Authentik, Keycloak...): all three, or none. */
  OIDC_ISSUER: optional,
  OIDC_CLIENT_ID: optional,
  OIDC_CLIENT_SECRET: optional,
  /** smtp(s)://user:password@host:port for the magic links (Secret). Unset: no magic link. */
  SMTP_URL: optional,
  MAIL_FROM: optional,

  /**
   * Public URL of the REST API v1 and of /mcp: on its own host (https://api.wishalia.example.com), or
   * under /api of the management app's host (https://app.wishalia.example.com/api). Unset: both are
   * off. Set by the chart from hosts.api or apiV1.onAppHost.
   */
  API_ORIGIN: z
    .url()
    .transform((url) => url.replace(/\/+$/, ""))
    .optional(),
  /** Requests per minute and per token, on the API v1 and on /mcp. */
  API_RATE_LIMIT: z.coerce.number().int().min(1).max(100_000).default(120),
  /** The MCP server for assistants (docs/mcp.md), next to the API v1: off without API_ORIGIN. */
  MCP_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
});

/** Where the API v1 and /mcp live on the management app's host, when they have no host of their own. */
export const API_PATH = "/api";

/** The path before /v1 and /mcp in their public address: « » on a host of their own. */
export const apiPath = (apiOrigin: string) => new URL(apiOrigin).pathname.replace(/\/+$/, "");

const schema = base.superRefine((config, context) => {
  const oidc = [config.OIDC_ISSUER, config.OIDC_CLIENT_ID, config.OIDC_CLIENT_SECRET].filter(Boolean);
  if (oidc.length !== 0 && oidc.length !== 3) {
    context.addIssue({
      code: "custom",
      path: ["OIDC_ISSUER"],
      message: "set OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET together",
    });
  }
  if (config.SMTP_URL && !config.MAIL_FROM) {
    context.addIssue({ code: "custom", path: ["MAIL_FROM"], message: "required with SMTP_URL" });
  }
  if (config.NODE_ENV === "production") {
    if (!config.DATABASE_URL) {
      context.addIssue({ code: "custom", path: ["DATABASE_URL"], message: "required in production" });
    }
    if (!config.AUTH_SECRET || config.AUTH_SECRET.length < 32) {
      context.addIssue({
        code: "custom",
        path: ["AUTH_SECRET"],
        message: "required in production, 32 characters or more",
      });
    }
    for (const key of ["APP_ORIGIN", "PUBLIC_ORIGIN", "API_ORIGIN"] as const) {
      if (config[key] !== undefined && !config[key].startsWith("https://")) {
        context.addIssue({ code: "custom", path: [key], message: "must be https:// in production" });
      }
    }
  }
  if (config.COOKIE_DOMAIN) {
    const domain = config.COOKIE_DOMAIN.replace(/^\./, "");
    for (const key of ["APP_ORIGIN", "PUBLIC_ORIGIN"] as const) {
      const host = new URL(config[key]).hostname;
      if (host !== domain && !host.endsWith(`.${domain}`)) {
        context.addIssue({
          code: "custom",
          path: ["COOKIE_DOMAIN"],
          message: `must contain the host of ${key}`,
        });
      }
    }
  }
  if (config.API_ORIGIN) {
    const { host } = new URL(config.API_ORIGIN);
    const path = apiPath(config.API_ORIGIN);
    const onApp = host === new URL(config.APP_ORIGIN).host;
    if (host === new URL(config.PUBLIC_ORIGIN).host || path !== (onApp ? API_PATH : "")) {
      context.addIssue({
        code: "custom",
        path: ["API_ORIGIN"],
        message: `the API v1 needs its own host, or ${API_PATH} on the management app's`,
      });
    }
  }
  if (config.APP_ORIGIN === config.PUBLIC_ORIGIN) {
    context.addIssue({
      code: "custom",
      path: ["APP_ORIGIN"],
      message: "the management app and the public view need two different hosts",
    });
  }
});

export type Config = z.infer<typeof schema>;

/** Reads and checks the configuration. Throws with every invalid variable at once. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid configuration:\n- ${problems.join("\n- ")}`);
  }
  return result.data;
}

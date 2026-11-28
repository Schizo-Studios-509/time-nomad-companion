import { env } from "cloudflare:workers";
import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { z } from "zod";
import { GitHubHandler } from "./github-handler";
import profiles from "./profiles.json";

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
  idempotentHint: true,
};
const result = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
});
const chartTypes = Object.keys(profiles) as [
  keyof typeof profiles,
  ...(keyof typeof profiles)[],
];
const record = z.looseObject({
  object_id: z.string(),
  source_id: z.string(),
  region: z.string(),
  longitude: z.number().min(0).lt(360).nullish(),
  latitude: z.number().min(-90).max(90).nullish(),
  declination: z.number().min(-90).max(90).nullish(),
  altitude: z.number().min(-90).max(90).nullish(),
  azimuth: z.number().min(0).lt(360).nullish(),
  ra_hours: z.number().min(0).lt(24).nullish(),
  house: z.int().min(1).max(12).nullish(),
});
const chartSchema = z.object({
  schema_version: z.literal("2.1.0").default("2.1.0"),
  chart_type: z.enum(chartTypes),
  configuration: z.object({
    zodiac: z.enum(["tropical", "sidereal", "unknown"]),
    house_system: z.string(),
    ayanamsa: z.string().nullish(),
  }),
  metadata: z.record(z.string(), z.json()).optional(),
  references: z.record(z.string(), z.string()).optional(),
  datasets: z.record(z.string(), z.array(record).nullable()),
});
function createServer() {
  const owner = getMcpAuthContext()?.props?.owner;
  if (typeof owner !== "string" || !/^\d+$/.test(owner))
    throw new Error("Sign in with GitHub.");
  const server = new McpServer({
    name: "Time Nomad Companion",
    version: "2.2.0",
  });
  server.registerTool(
    "get_profiles",
    {
      description: "List supported chart families and dataset names.",
      inputSchema: z.object({}),
      annotations: readOnly,
    },
    async () => result(profiles),
  );
  server.registerTool(
    "calculate_aspect",
    {
      description:
        "Calculate shortest separation and orb for two ecliptic longitudes in degrees.",
      annotations: readOnly,
      inputSchema: z.object({
        a: z.number().min(0).lt(360),
        b: z.number().min(0).lt(360),
        angle: z.number().min(0).max(180),
      }),
    },
    async ({ a, b, angle }) => {
      const d = Math.abs(a - b);
      const separation = Math.min(d, 360 - d);
      return result({ separation, orb: Math.abs(separation - angle) });
    },
  );
  server.registerTool(
    "convert_ra",
    {
      description: "Convert right ascension in decimal hours to degrees.",
      annotations: readOnly,
      inputSchema: z.object({ hours: z.number().min(0).lt(24) }),
    },
    async ({ hours }) => result({ ra_degrees: hours * 15 }),
  );
  server.registerTool(
    "import_chart",
    {
      description:
        "Save a chart in your signed-in account when you explicitly request a save. Returns its chart ID.",
      annotations: { ...readOnly, readOnlyHint: false, idempotentHint: false },
      inputSchema: z.object({ chart: chartSchema }),
    },
    async ({ chart }) => {
      if (
        Object.keys(chart.datasets).some(
          (key) => !profiles[chart.chart_type].includes(key),
        )
      )
        throw new Error("Unsupported dataset for this chart family.");
      const payload = JSON.stringify(chart);
      if (new TextEncoder().encode(payload).length > 256 * 1024)
        throw new Error("Chart exceeds 256 KiB.");
      const id = crypto.randomUUID();
      await env.CHARTS.prepare(
        "INSERT INTO charts(owner,id,payload) VALUES (?,?,?)",
      )
        .bind(owner, id, payload)
        .run();
      return result({ chart_id: id });
    },
  );
  server.registerTool(
    "list_charts",
    {
      description: "List your saved chart IDs in pages of 100.",
      annotations: readOnly,
      inputSchema: z.object({ after: z.uuid().optional() }),
    },
    async ({ after }) => {
      const rows = await env.CHARTS.prepare(
        "SELECT id FROM charts WHERE owner=? AND id>? ORDER BY id LIMIT 101",
      )
        .bind(owner, after ?? "")
        .all<{ id: string }>();
      const ids = rows.results.slice(0, 100).map((row) => row.id);
      return result({ ids, next: rows.results.length > 100 ? ids[99] : null });
    },
  );
  server.registerTool(
    "get_chart",
    {
      description: "Retrieve a chart saved under your GitHub account.",
      annotations: readOnly,
      inputSchema: z.object({ chart_id: z.uuid() }),
    },
    async ({ chart_id }) => {
      const payload = await env.CHARTS.prepare(
        "SELECT payload FROM charts WHERE owner=? AND id=?",
      )
        .bind(owner, chart_id)
        .first<string>("payload");
      if (!payload) throw new Error("Chart not found.");
      return result(JSON.parse(payload));
    },
  );
  server.registerTool(
    "delete_chart",
    {
      description:
        "Permanently delete one of your saved charts when you request removal.",
      annotations: { ...readOnly, readOnlyHint: false, destructiveHint: true },
      inputSchema: z.object({ chart_id: z.uuid() }),
    },
    async ({ chart_id }) => {
      const outcome = await env.CHARTS.prepare(
        "DELETE FROM charts WHERE owner=? AND id=?",
      )
        .bind(owner, chart_id)
        .run();
      return result({ deleted: outcome.meta.changes === 1 });
    },
  );
  return server;
}
const mcp = createMcpHandler(createServer);
export default {
  async fetch(request: Request, bindings: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (url.pathname === "/")
      return new Response(
        "Time Nomad Companion by Schizo-Studios-509. Connect an MCP client at /mcp and sign in with GitHub.",
      );
    if (
      ["/authorize", "/callback"].includes(url.pathname) &&
      !(
        bindings.GITHUB_CLIENT_ID &&
        bindings.GITHUB_CLIENT_SECRET &&
        bindings.COOKIE_ENCRYPTION_KEY
      )
    )
      return new Response("GitHub sign-in is awaiting publisher setup.", {
        status: 503,
      });
    const provider = new OAuthProvider({
      apiHandler: { fetch: mcp },
      apiRoute: "/mcp",
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/token",
      clientRegistrationEndpoint: "/register",
      defaultHandler: GitHubHandler,
      resourceMetadata: { resource: url.origin + "/mcp" },
    });
    return provider.fetch(request, bindings, ctx);
  },
};

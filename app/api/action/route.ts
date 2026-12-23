/**
 * M12: POST /api/action { action: "start" | "stop" | "forward" | "ignore" | "report" | "verify" | "delete" }
 * The buttons. Each one writes a little state and sends one event (see src/world/actions.ts).
 */
import { ActionError, actions, isAction } from "@/src/world/actions";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const action = body?.action;
  if (!isAction(action)) return Response.json({ ok: false, message: "Unknown action" }, { status: 400 });
  try {
    const message = await actions[action]();
    return Response.json({ ok: true, message });
  } catch (e) {
    if (e instanceof ActionError) return Response.json({ ok: false, message: e.message }, { status: 409 });
    console.error(e);
    return Response.json({ ok: false, message: "The Bureau's fax machine jammed. Try again." }, { status: 500 });
  }
}

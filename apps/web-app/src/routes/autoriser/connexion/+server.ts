import { redirect } from "@sveltejs/kit";

import type { RequestHandler } from "./$types";

/** What the API adds to a request to sign it: signed anew once the person is signed in. */
const SIGNATURE = /^(sig|exp|ba_.*)$/;

/**
 * Signing in on the way to the consent page (docs/mcp.md): by the usual page, any way the person
 * likes, then the assistant's request starts again from the top.
 */
export const GET: RequestHandler = ({ url }) => {
  const params = new URLSearchParams(url.search);
  for (const name of [...params.keys()]) if (SIGNATURE.test(name)) params.delete(name);
  // « Sign in again » is what this page does: asked twice, it would go round in circles
  params.delete("max_age");
  const prompt = (params.get("prompt") ?? "").split(" ").filter((one) => one && one !== "login");
  if (prompt.length > 0) params.set("prompt", prompt.join(" "));
  else params.delete("prompt");
  // The one sign URLSearchParams leaves that Better Auth refuses in the address of a magic link
  const query = params.toString().replaceAll("*", "%2A");
  redirect(303, `/connexion?retour=${encodeURIComponent(`/auth/oauth2/authorize?${query}`)}`);
};

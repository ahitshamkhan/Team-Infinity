import "server-only";
import { type Context, authorized, body, json, uuid } from "./http";
import {
  getRoles,
  groupAdminSlotSchema,
  managedGroups,
  setGroupAdmin,
  setGroupAdminSchema,
  setTeamLead,
  setTeamLeadSchema,
} from "./services/roles";

/** Role management and group admin routes. Returns null when the path is not one of them. */
export async function rolesApi(c: Context, path: string) {
  const method = c.request.method;
  if (method === "GET" && path === "admin/roles") {
    await authorized(c, "admin");
    return json(await getRoles());
  }
  if (method === "GET" && path === "group-admin/groups") {
    const a = await authorized(c, "group_admin");
    return json(await managedGroups(a.adminSlot));
  }
  const write = /^admin\/roles\/(group-admins|team-leads)\/([^/]+)$/.exec(path);
  if (method !== "PUT" || !write) return null;
  const a = await authorized(c, "admin");
  if (write[1] === "group-admins") {
    const slot = groupAdminSlotSchema.parse(write[2]);
    const input = await body(c, setGroupAdminSchema);
    return json(await setGroupAdmin(a.session.id, slot, input, c.requestId));
  }
  const groupId = uuid.parse(write[2]);
  const input = await body(c, setTeamLeadSchema);
  return json(await setTeamLead(a.session.id, groupId, input, c.requestId));
}

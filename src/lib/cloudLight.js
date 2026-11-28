// Cheap check used by the background sync (every 20 s and whenever a tab becomes visible).
// It asks only for each project's id, revision and position (a few bytes), never for the project data itself.
// The full data is downloaded by fetchCloud only when a revision or the person's access has really changed.
// The result has the same shape as fetchCloud's, minus the data and the navigation row.

export async function fetchCloudLight(sb, userId) {
  const [pr, ad, mb] = await Promise.all([
    sb.from('projects').select('id,rev,position').order('position', { ascending: true }),
    sb.from('app_admins').select('user_id').maybeSingle(),
    sb.from('project_members').select('project_id,role').eq('user_id', userId),
  ]);
  if (pr.error) throw pr.error;
  // Same rule as fetchCloud: if the sharing tables are not set up yet, the signed-in person is the Admin.
  const missing = (e) => e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message || ''));
  const legacy = missing(ad.error) || missing(mb.error);
  if (!legacy && ad.error) throw ad.error;
  if (!legacy && mb.error) throw mb.error;
  const roles = {};
  (mb.data || []).forEach((m) => { roles[m.project_id] = m.role; });
  const access = { admin: legacy ? true : !!ad.data, roles };
  return { rows: pr.data || [], access };
}

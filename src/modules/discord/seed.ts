/** Demo Discord data: placeholder ids (nothing is sent in demo mode), one course mapping and three linked accounts */
import { hasTable } from '../index';

export async function seedDiscord(db: D1Database): Promise<void> {
  if (!hasTable('discord_settings')) return;
  const course = await db.prepare("SELECT id FROM courses WHERE tenant_id = 1 AND status = '운영' ORDER BY id LIMIT 1").first<{ id: number }>();
  const { results: ts } = course
    ? await db.prepare("SELECT id FROM trainees WHERE course_id = ? AND status = '수강중' ORDER BY CASE WHEN user_id IS NULL THEN 1 ELSE 0 END, id LIMIT 3").bind(course.id).all<{ id: number }>()
    : { results: [] as { id: number }[] };
  const names = ['seoyoon.dev', 'gunwoo_k', 'haeun.codes'];
  const stmts: D1PreparedStatement[] = [
    db
      .prepare('INSERT INTO discord_settings (tenant_id, guild_id, staff_channel_id, notice_channel_id, alumni_role_id, invite_url, mask_names, digest) VALUES (1, ?, ?, ?, ?, ?, 1, 1)')
      .bind('100000000000000001', '100000000000000002', '100000000000000003', '100000000000000004', 'https://discord.gg/example'),
  ];
  if (course) stmts.push(db.prepare('INSERT INTO discord_courses (course_id, tenant_id, role_id, channel_id) VALUES (?, 1, ?, ?)').bind(course.id, '100000000000000011', '100000000000000012'));
  ts.forEach((t, i) =>
    stmts.push(
      db
        .prepare("INSERT INTO discord_links (trainee_id, tenant_id, discord_user_id, discord_name, consent_at, linked_at, synced_at) VALUES (?, 1, ?, ?, datetime('now', '-3 days'), datetime('now', '-3 days'), datetime('now', '-3 days'))")
        .bind(t.id, `20000000000000000${i}`, names[i]),
    ),
  );
  stmts.push(
    db.prepare("INSERT INTO discord_log (tenant_id, kind, target, ok, detail, created_at) VALUES (1, 'digest', 'staff', 1, '데모 기록', datetime('now', '-1 days'))"),
    db.prepare("INSERT INTO discord_log (tenant_id, kind, target, ok, detail, created_at) VALUES (1, 'notice', '모의 면접 신청 안내', 1, '데모 기록', datetime('now', '-6 days'))"),
  );
  await db.batch(stmts);
}

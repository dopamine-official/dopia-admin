// The dashboard's metrics: fixed, read-only queries. A request only fills the placeholders
// {uid}, {offset} and {character}, which PostHog binds as values.
export type Source = "EVENTS" | "USER" | "BIGQUERY" | "BILLING";
export type Metric = {
  source: Source;
  query: string;
  pageSize: number;
  needsCharacter: boolean;
};
const metric = (
  source: Source,
  query = "",
  pageSize = 0,
  needsCharacter = false,
): Metric => ({ source, query, pageSize, needsCharacter });
// The dashboard counts users, not the operator: every aggregate leaves out the PostHog
// cohort "개발자" (members are added by hand in the PostHog project). A user's own detail
// (USER) is not filtered, so the operator's account can still be opened by ID.
const NOT_DEVELOPER = `person_id NOT IN COHORT '개발자'`;
const events = (query: string) =>
  metric(
    "EVENTS",
    query.replaceAll(
      "FROM events WHERE",
      `FROM events WHERE ${NOT_DEVELOPER} AND`,
    ),
  );

const NO_FAKE_AI = `NOT (event = '$ai_generation' AND coalesce(toString(properties.$ai_provider), '') = 'fake')`;
const TAIPEI_DAY = `toDate(toTimeZone(timestamp, 'Asia/Taipei'))`;
const NOT_AI_DETAIL = `event NOT IN ('$ai_span', '$ai_trace', '$ai_generation_summary', '$ai_trace_summary')`;
const THE_USER =
  `person_id IN (SELECT person_id FROM events WHERE timestamp >= now() - INTERVAL 30 DAY ` +
  `AND (toString(person_id) = {uid} OR distinct_id = {uid}) LIMIT 1)`;
const WEB_EVENTS =
  `'chat_open_failed', 'recent_chats_load_failed', 'chat_delete_failed', 'login_failed', 'message_reply_failed', ` +
  `'profile_update_failed', 'logout_failed', 'withdraw_failed', 'consent_failed', 'adult_verification_failed', 'error_screen_viewed'`;
const WEB_FAIL = `(event IN (${WEB_EVENTS}) OR (event = '$exception' AND coalesce(toString(properties.$lib), '') = 'web'))`;
const SERVER_EXCEPTION = `(event = '$exception' AND coalesce(toString(properties.$lib), '') != 'web' AND coalesce(toString(properties.service), '') != 'chat-ai')`;
const SERVER_FAIL = `(event IN ('server_turn_failed', 'server_login_failed', 'server_merge_failed') OR ${SERVER_EXCEPTION})`;
const AI_UNAVAILABLE = `(event = 'server_turn_failed' AND toString(properties.error_code) = 'ai_unavailable')`;
const AI_EXCEPTION = `(event = '$exception' AND coalesce(toString(properties.service), '') = 'chat-ai')`;
const AI_API_ERROR = `(event = '$ai_generation' AND properties.$ai_is_error = true)`;
const AI_FAIL_KEY =
  `coalesce(nullIf(toString(properties.$ai_trace_id), ''), nullIf(toString(properties.request_id), ''), ` +
  `nullIf(toString(properties.ai_request_id), ''), toString(uuid))`;
const AI_FAIL = `(${AI_API_ERROR} OR ${AI_UNAVAILABLE} OR ${AI_EXCEPTION})`;
const INC_EVENTS =
  `${WEB_EVENTS}, 'not_found_viewed', '$exception', 'server_turn_failed', 'server_turn_completed', 'server_turn_rejected', ` +
  `'server_login_failed', 'server_login_succeeded', 'server_merge_failed', '$ai_generation'`;

/** Users who went through each step within 24 hours, in order. */
function funnel(...steps: string[]) {
  const numbers = steps.map((_, i) => i + 1).join(", ");
  return `
    SELECT arrayJoin([${numbers}]) AS step, countIf(level >= step) AS users,
      if(countIf(level >= 1) = 0, NULL, round(countIf(level >= step) / countIf(level >= 1) * 100, 1)) AS pct,
      if(step = 1 OR countIf(level >= 1) = 0, NULL,
        round((countIf(level >= step - 1) - countIf(level >= step)) / countIf(level >= 1) * 100, 1)) AS drop_pp
    FROM (SELECT person_id, windowFunnel(86400)(toDateTime(timestamp), ${steps.map((s) => `event = '${s}'`).join(", ")}) AS level
      FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event IN (${steps.map((s) => `'${s}'`).join(", ")})
      GROUP BY person_id)
    GROUP BY step ORDER BY step
    `;
}

export const METRICS: Record<string, Metric> = {
  summary: events(
    `
                SELECT uniqIf(person_id, ${TAIPEI_DAY} = toDate(toTimeZone(now(), 'Asia/Taipei')) - 1) AS dau,
                  uniqIf(person_id, timestamp >= now() - INTERVAL 7 DAY) AS wau,
                  uniq(person_id) AS mau,
                  if(mau = 0, NULL, round(dau / mau * 100, 1)) AS stickiness_pct,
                  count() AS turns, mau AS chatters,
                  if(chatters = 0, NULL, round(turns / chatters, 1)) AS turns_per_chatter
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event = 'server_turn_completed'
                `,
  ),
  daily: events(
    `
                SELECT ${TAIPEI_DAY} AS day,
                  uniqIf(person_id, event = 'server_turn_completed') AS chatters,
                  uniqIf(person_id, event = 'server_login_succeeded' AND properties.is_new_member = true) AS new_members
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY
                  AND event IN ('server_turn_completed', 'server_login_succeeded')
                GROUP BY day ORDER BY day DESC
                `,
  ),
  activation: events(
    `
                SELECT count() AS signups, countIf(activated) AS activated, if(signups = 0, NULL, round(activated / signups * 100, 1)) AS rate_pct
                FROM (SELECT person_id,
                    minIf(timestamp, event = 'server_login_succeeded' AND properties.is_new_member = true) AS signup_at,
                    groupArrayIf(timestamp, event = 'server_turn_completed') AS turn_times,
                    arrayExists(t -> t >= signup_at AND t <= signup_at + INTERVAL 1 DAY, turn_times) AS activated
                  FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event IN ('server_login_succeeded', 'server_turn_completed')
                  GROUP BY person_id
                  HAVING countIf(event = 'server_login_succeeded' AND properties.is_new_member = true) > 0
                    AND signup_at <= now() - INTERVAL 1 DAY)
                `,
  ),
  retention_daily: events(
    `
                SELECT arrayJoin(range(1, 8)) AS n, countIf(signup_day + n < toDate(toTimeZone(now(), 'Asia/Taipei'))) AS eligible,
                  countIf(signup_day + n < toDate(toTimeZone(now(), 'Asia/Taipei')) AND has(active_days, signup_day + n)) AS returned,
                  if(eligible = 0, NULL, round(returned / eligible * 100, 1)) AS rate_pct
                FROM (SELECT person_id,
                    toDate(toTimeZone(minIf(timestamp, event = 'server_login_succeeded' AND properties.is_new_member = true), 'Asia/Taipei'))
                      AS signup_day,
                    groupUniqArrayIf(${TAIPEI_DAY}, event = 'server_turn_completed') AS active_days
                  FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event IN ('server_turn_completed', 'server_login_succeeded')
                  GROUP BY person_id HAVING countIf(event = 'server_login_succeeded' AND properties.is_new_member = true) > 0)
                GROUP BY n ORDER BY n
                `,
  ),
  retention_weekly: events(
    `
                SELECT arrayJoin(range(1, 8)) AS n,
                  countIf(signup_week + n * 7 < toStartOfWeek(toDate(toTimeZone(now(), 'Asia/Taipei')), 1)) AS eligible,
                  countIf(signup_week + n * 7 < toStartOfWeek(toDate(toTimeZone(now(), 'Asia/Taipei')), 1)
                    AND has(active_weeks, signup_week + n * 7)) AS returned,
                  if(eligible = 0, NULL, round(returned / eligible * 100, 1)) AS rate_pct
                FROM (SELECT person_id,
                    toDate(toStartOfWeek(toDate(toTimeZone(
                      minIf(timestamp, event = 'server_login_succeeded' AND properties.is_new_member = true), 'Asia/Taipei')), 1)) AS signup_week,
                    groupUniqArrayIf(toDate(toStartOfWeek(${TAIPEI_DAY}, 1)), event = 'server_turn_completed') AS active_weeks
                  FROM events WHERE timestamp >= now() - INTERVAL 70 DAY AND event IN ('server_turn_completed', 'server_login_succeeded')
                  GROUP BY person_id HAVING countIf(event = 'server_login_succeeded' AND properties.is_new_member = true) > 0)
                GROUP BY n ORDER BY n
                `,
  ),
  ai_summary: events(
    `
                SELECT count() AS calls, uniq(properties.$ai_trace_id) AS turns, uniq(person_id) AS users,
                  countIf(properties.$ai_is_error = true) AS errors,
                  sum(toFloat(properties.$ai_input_tokens)) AS input_tokens, sum(toFloat(properties.$ai_output_tokens)) AS output_tokens,
                  round(sum(toFloat(properties.$ai_total_cost_usd)), 4) AS cost_usd,
                  if(turns = 0, NULL, round(cost_usd / turns, 4)) AS cost_per_turn_usd,
                  if(users = 0, NULL, round(cost_usd / users, 4)) AS cost_per_user_usd
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event = '$ai_generation' AND ${NO_FAKE_AI}
                `,
  ),
  ai_daily: events(
    `
                SELECT ${TAIPEI_DAY} AS day, count() AS calls,
                  sum(toFloat(properties.$ai_input_tokens)) + sum(toFloat(properties.$ai_output_tokens)) AS tokens,
                  round(sum(toFloat(properties.$ai_total_cost_usd)), 4) AS cost_usd
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event = '$ai_generation' AND ${NO_FAKE_AI}
                GROUP BY day ORDER BY day DESC
                `,
  ),
  ai_by_model: events(
    `
                SELECT properties.$ai_provider AS provider, properties.$ai_model AS model, count() AS calls,
                  sum(toFloat(properties.$ai_input_tokens)) AS input_tokens, sum(toFloat(properties.$ai_output_tokens)) AS output_tokens,
                  round(sum(toFloat(properties.$ai_total_cost_usd)), 4) AS cost_usd
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event = '$ai_generation' AND ${NO_FAKE_AI}
                GROUP BY provider, model ORDER BY calls DESC LIMIT 50
                `,
  ),
  // {table} is the billing export table from the settings, never a request value.
  gcp_cost: metric(
    "BIGQUERY",
    `
                SELECT CONCAT(SUBSTR(invoice.month, 1, 4), '-', SUBSTR(invoice.month, 5, 2)) AS id,
                  ROUND(SUM(cost / currency_conversion_rate), 2) AS usd,
                  ROUND(SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) AS c), 0) / currency_conversion_rate), 2) AS credit_usd
                FROM \`{table}\` GROUP BY id ORDER BY id DESC LIMIT 36
                `,
  ),
  ph_spend: metric("BILLING"),
  ph_usage: metric("BILLING"),
  ph_events_daily: metric("BILLING"),
  inc_summary: events(
    `
                SELECT countIf(${WEB_FAIL}) AS web_fails,
                  countIf(${WEB_FAIL} AND timestamp >= now() - INTERVAL 1 DAY) AS web_fails_24h,
                  uniqIf(person_id, ${WEB_FAIL}) AS web_fail_users,
                  countIf(event = 'error_screen_viewed') AS error_screens, countIf(event = 'not_found_viewed') AS not_found,
                  countIf(event = 'server_turn_completed') AS turns_done, countIf(event = 'server_turn_failed') AS turns_failed,
                  if(turns_done + turns_failed = 0, NULL, round(turns_failed / (turns_done + turns_failed) * 100, 1)) AS turn_fail_pct,
                  countIf(event = 'server_login_succeeded') AS logins_ok, countIf(event = 'server_login_failed') AS logins_failed,
                  if(logins_ok + logins_failed = 0, NULL, round(logins_failed / (logins_ok + logins_failed) * 100, 1)) AS login_fail_pct,
                  countIf(event = 'server_merge_failed') AS merge_failed, countIf(event = 'server_turn_rejected') AS turns_rejected,
                  countIf(${SERVER_EXCEPTION}) AS server_exceptions,
                  countIf(${SERVER_FAIL}) AS server_fails,
                  countIf(${SERVER_FAIL} AND timestamp >= now() - INTERVAL 1 DAY) AS server_fails_24h,
                  countIf(event = '$ai_generation') AS ai_calls, countIf(${AI_API_ERROR}) AS ai_errors,
                  if(ai_calls = 0, NULL, round(ai_errors / (ai_calls) * 100, 1)) AS ai_error_pct,
                  countIf(${AI_UNAVAILABLE}) AS ai_unavailable_turns, countIf(${AI_EXCEPTION}) AS ai_exceptions,
                  uniqIf(${AI_FAIL_KEY}, ${AI_FAIL}) AS ai_fails,
                  uniqIf(${AI_FAIL_KEY}, ${AI_FAIL} AND timestamp >= now() - INTERVAL 1 DAY) AS ai_fails_24h,
                  round(quantileIf(0.95)(toFloat(properties.generation_ms), event = 'server_turn_completed') / 1000, 1) AS gen_p95_s,
                  round(quantileIf(0.95)(toFloat(properties.ttft_ms), event = 'server_turn_completed') / 1000, 1) AS ttft_p95_s
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event IN (${INC_EVENTS}) AND ${NO_FAKE_AI}
                `,
  ),
  inc_daily: events(
    `
                SELECT ${TAIPEI_DAY} AS day, countIf(${WEB_FAIL}) AS web, countIf(${SERVER_FAIL}) AS server,
                  uniqIf(${AI_FAIL_KEY}, ${AI_FAIL}) AS ai, countIf(${AI_API_ERROR}) AS ai_api,
                  uniqIf(${AI_FAIL_KEY}, (${AI_UNAVAILABLE} OR ${AI_EXCEPTION})) AS ai_server
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event IN (${INC_EVENTS}) AND ${NO_FAKE_AI}
                GROUP BY day ORDER BY day DESC
                `,
  ),
  inc_web: events(
    `
                SELECT multiIf(event = 'chat_open_failed', '채팅방 열기 실패', event = 'recent_chats_load_failed', '최근 대화 불러오기 실패',
                    event = 'chat_delete_failed', '대화 삭제 실패', event = 'login_failed', '로그인 실패',
                    event = 'message_reply_failed', '답장 받기 실패', event = 'profile_update_failed', '프로필 수정 실패',
                    event = 'logout_failed', '로그아웃 실패', event = 'withdraw_failed', '탈퇴 실패', event = 'consent_failed', '약관 동의 실패',
                    event = 'adult_verification_failed', '성인 인증 실패', event = 'error_screen_viewed', '오류 화면 노출',
                    event = '$exception', '웹 예외', event) AS label,
                  event,
                  coalesce(nullIf(toString(properties.error_code), ''), nullIf(toString(properties.reason), ''),
                    nullIf(toString(properties.code), ''),
                    nullIf(arrayStringConcat(JSONExtract(coalesce(toString(properties.$exception_types), '[]'), 'Array(String)'), ', '), ''),
                    '-') AS why,
                  count() AS fails, uniq(person_id) AS users,
                  formatDateTime(toTimeZone(max(timestamp), 'Asia/Taipei'), '%m-%d %H:%i') AS last_at
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND ${WEB_FAIL}
                GROUP BY label, event, why ORDER BY fails DESC LIMIT 50
                `,
  ),
  inc_server: events(
    `
                SELECT multiIf(event = 'server_turn_failed', '채팅 턴 실패', event = 'server_login_failed', '로그인 실패',
                    event = 'server_merge_failed', '계정 통합 실패', event = 'server_turn_rejected', '채팅 턴 거절',
                    event = '$exception', '서버 예외', event) AS label,
                  event,
                  coalesce(nullIf(toString(properties.stage), ''), nullIf(coalesce(toString(properties.service), ''), ''), '-') AS stage,
                  coalesce(nullIf(toString(properties.error_code), ''), nullIf(toString(properties.reason), ''),
                    nullIf(toString(properties.code), ''),
                    nullIf(arrayStringConcat(JSONExtract(coalesce(toString(properties.$exception_types), '[]'), 'Array(String)'), ', '), ''),
                    '-') AS why,
                  count() AS fails, uniq(person_id) AS users,
                  formatDateTime(toTimeZone(max(timestamp), 'Asia/Taipei'), '%m-%d %H:%i') AS last_at
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND (${SERVER_FAIL} OR event = 'server_turn_rejected')
                GROUP BY label, event, stage, why ORDER BY fails DESC LIMIT 50
                `,
  ),
  inc_ai_server: events(
    `
                SELECT multiIf(event = '$exception', '서버 오류', '답변을 못 받은 턴') AS label,
                  event,
                  coalesce(nullIf(toString(properties.subtask), ''), nullIf(toString(properties.stage), ''), '-') AS stage,
                  coalesce(
                    nullIf(arrayStringConcat(JSONExtract(coalesce(toString(properties.$exception_types), '[]'), 'Array(String)'), ', '), ''),
                    nullIf(toString(properties.error_code), ''), '-') AS why,
                  count() AS fails, uniq(person_id) AS users,
                  formatDateTime(toTimeZone(max(timestamp), 'Asia/Taipei'), '%m-%d %H:%i') AS last_at
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND (${AI_EXCEPTION} OR ${AI_UNAVAILABLE})
                GROUP BY label, event, stage, why ORDER BY fails DESC LIMIT 50
                `,
  ),
  inc_ai: events(
    `
                SELECT coalesce(toString(properties.$ai_model), '-') AS model, coalesce(toString(properties.$ai_provider), '-') AS provider,
                  count() AS calls, countIf(properties.$ai_is_error = true) AS errors,
                  if(calls = 0, NULL, round(errors / (calls) * 100, 1)) AS error_pct,
                  round(quantile(0.5)(toFloat(properties.$ai_latency)), 2) AS p50_s,
                  round(quantile(0.95)(toFloat(properties.$ai_latency)), 2) AS p95_s,
                  round(quantile(0.95)(toFloat(properties.$ai_time_to_first_token)), 2) AS ttft_p95_s
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event = '$ai_generation' AND ${NO_FAKE_AI}
                GROUP BY model, provider ORDER BY error_pct DESC, calls DESC LIMIT 30
                `,
  ),
  users_recent: events(
    `
                SELECT toString(person_id) AS pid, argMax(distinct_id, timestamp) AS account_id,
                  max(properties.is_member = true) AS is_member, any(person.properties.$geoip_country_code) AS country,
                  any(person.properties.$initial_referring_domain) AS referrer, any(person.properties.$initial_utm_source) AS utm_source,
                  formatDateTime(toTimeZone(min(timestamp), 'Asia/Taipei'), '%Y-%m-%d %H:%i') AS first_seen,
                  formatDateTime(toTimeZone(max(timestamp), 'Asia/Taipei'), '%Y-%m-%d %H:%i') AS last_seen,
                  count() AS events, countIf(event = 'server_turn_completed') AS turns
                FROM events WHERE timestamp >= now() - INTERVAL 7 DAY
                GROUP BY person_id HAVING countIf(event = '$pageview') > 0 ORDER BY max(timestamp) DESC LIMIT 50
                `,
  ),
  user_profile: metric(
    "USER",
    `
                SELECT argMax(distinct_id, timestamp) AS account_id, max(properties.is_member = true) AS is_member,
                  any(person.properties.$geoip_country_code) AS country, any(person.properties.$initial_referring_domain) AS referrer,
                  any(person.properties.$initial_utm_source) AS utm_source, any(person.properties.$initial_utm_medium) AS utm_medium,
                  any(person.properties.$initial_utm_campaign) AS utm_campaign, any(person.properties.$initial_utm_content) AS utm_content,
                  any(person.properties.$initial_utm_term) AS utm_term, any(person.properties.$initial_pathname) AS landing_path,
                  any(person.properties.$initial_device_type) AS device,
                  formatDateTime(toTimeZone(min(timestamp), 'Asia/Taipei'), '%Y-%m-%d %H:%i') AS first_seen,
                  formatDateTime(toTimeZone(max(timestamp), 'Asia/Taipei'), '%Y-%m-%d %H:%i') AS last_seen,
                  count() AS events, countIf(event = 'server_turn_completed') AS turns, countIf(event = 'server_turn_failed') AS failed_turns
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND ${THE_USER}
                `,
  ),
  user_timeline: metric(
    "USER",
    `
                SELECT id, ts, event, page, path, character_id, room_id, turn_index, reason, error_code, model, referrer, utm_source, total
                FROM (SELECT toString(uuid) AS id, formatDateTime(toTimeZone(timestamp, 'Asia/Taipei'), '%Y-%m-%d %H:%i:%S') AS ts, event,
                  properties.page AS page, properties.$pathname AS path, properties.character_id AS character_id,
                  properties.room_id AS room_id, properties.turn_index AS turn_index, properties.reason AS reason,
                  properties.error_code AS error_code, properties.$ai_model AS model, properties.$referring_domain AS referrer,
                  properties.utm_source AS utm_source, count() OVER () AS total,
                  row_number() OVER (ORDER BY timestamp ASC, uuid ASC) AS rn
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND ${THE_USER} AND ${NOT_AI_DETAIL})
                WHERE rn > {offset} ORDER BY rn LIMIT 100
                `,
    100,
  ),
  user_last_day: metric(
    "USER",
    `
                SELECT formatDateTime(toTimeZone(timestamp, 'Asia/Taipei'), '%Y-%m-%d %H:%i:%S') AS ts, event, properties.page AS page,
                  properties.$pathname AS path, properties.error_code AS error_code, properties.is_new_member AS is_new_member,
                  properties.reason AS reason
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND ${THE_USER} AND ${NOT_AI_DETAIL}
                  AND ${TAIPEI_DAY} = (SELECT max(${TAIPEI_DAY}) FROM events
                    WHERE timestamp >= now() - INTERVAL 30 DAY AND ${NOT_AI_DETAIL} AND ${THE_USER})
                ORDER BY timestamp ASC, uuid ASC LIMIT 300
                `,
  ),
  user_chat_chars: metric(
    "USER",
    `
                SELECT concat('h', hex(toString(properties.character_name))) AS key, properties.character_name AS character_name,
                  count() AS turns, countIf(is_error) AS fails,
                  formatDateTime(toTimeZone(max(timestamp), 'Asia/Taipei'), '%Y-%m-%d %H:%i') AS last_at
                FROM posthog.ai_events WHERE timestamp >= now() - INTERVAL 30 DAY AND event = '$ai_generation' AND ${THE_USER}
                GROUP BY key, character_name ORDER BY max(timestamp) DESC LIMIT 50
                `,
  ),
  user_chats: metric(
    "USER",
    `
                SELECT id, ts, character_name, is_error, user_text, user_len, reply_text, reply_len, total
                FROM (SELECT toString(uuid) AS id, formatDateTime(toTimeZone(timestamp, 'Asia/Taipei'), '%Y-%m-%d %H:%i:%S') AS ts,
                  properties.character_name AS character_name, is_error,
                  substringUTF8(JSONExtractString(toString(input), -1, 'content'), 1, 1000) AS user_text,
                  lengthUTF8(JSONExtractString(toString(input), -1, 'content')) AS user_len,
                  substringUTF8(JSONExtractString(toString(output_choices), 1, 'content'), 1, 1500) AS reply_text,
                  lengthUTF8(JSONExtractString(toString(output_choices), 1, 'content')) AS reply_len,
                  count() OVER () AS total, row_number() OVER (ORDER BY timestamp DESC, uuid DESC) AS rn
                FROM posthog.ai_events WHERE timestamp >= now() - INTERVAL 30 DAY AND event = '$ai_generation' AND ${THE_USER}
                  AND concat('h', hex(toString(properties.character_name))) = {character})
                WHERE rn > {offset} ORDER BY rn LIMIT 10
                `,
    10,
    true,
  ),
  screen_moves: events(
    `
                SELECT pair.1 AS from_screen, pair.2 AS to_screen, count() AS moves
                FROM (SELECT arrayJoin(arrayZip(arrayPushFront(steps, 'start'), arrayPushBack(steps, 'exit'))) AS pair
                  FROM (SELECT properties.$session_id AS sid,
                      arrayMap(x -> x.2, arraySort(x -> x.1, groupArray((timestamp, event)))) AS raw_steps,
                      arrayFilter((x, i) -> i = 1 OR x != raw_steps[i - 1], raw_steps, arrayEnumerate(raw_steps)) AS steps
                    FROM events WHERE timestamp >= now() - INTERVAL 30 DAY
                      AND event IN ('home_viewed', 'chat_room_viewed', 'me_viewed', 'login_modal_viewed', 'consent_modal_viewed',
                        'adult_verification_viewed', 'not_found_viewed', 'error_screen_viewed')
                      AND properties.$session_id IS NOT NULL
                    GROUP BY sid))
                GROUP BY from_screen, to_screen ORDER BY moves DESC LIMIT 200
                `,
  ),
  feedback_summary: events(
    `
                SELECT countIf(event = 'exit_feedback_viewed') AS viewed, countIf(event = 'exit_feedback_submitted') AS submitted,
                  if(viewed = 0, NULL, round(submitted / viewed * 100, 1)) AS rate_pct,
                  if(submitted = 0, NULL, round(avgIf(toFloat(properties.score), event = 'exit_feedback_submitted'), 1)) AS avg_score
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event IN ('exit_feedback_viewed', 'exit_feedback_submitted')
                `,
  ),
  feedback_list: events(
    `
                SELECT formatDateTime(toTimeZone(timestamp, 'Asia/Taipei'), '%Y-%m-%d %H:%i') AS ts, distinct_id AS account_id,
                  properties.character_name AS character_name, properties.turns AS turns, properties.score AS score,
                  properties.comment AS comment
                FROM events WHERE timestamp >= now() - INTERVAL 30 DAY AND event = 'exit_feedback_submitted'
                ORDER BY timestamp DESC LIMIT 100
                `,
  ),
  funnel_chat: events(
    funnel(
      `home_viewed`,
      `chat_room_viewed`,
      `message_send_clicked`,
      `message_reply_completed`,
    ),
  ),
  funnel_login: events(
    funnel(`home_viewed`, `login_modal_viewed`, `login_succeeded`),
  ),
  funnel_consent: events(
    funnel(`consent_modal_viewed`, `consent_checked`, `consent_agree_clicked`),
  ),
  funnel_adult: events(
    funnel(`adult_verification_viewed`, `adult_verification_submit_clicked`),
  ),
  funnel_login_modal: events(
    funnel(`login_modal_viewed`, `login_provider_clicked`, `login_succeeded`),
  ),
};

import { qbo } from './client.js';
import { ATTACHABLE_TYPES, LIST_ENTITIES } from './catalog.js';
import { logger } from '../lib/logger.js';

/** List (master-data) types an attachment can hang off — never date-scoped. */
const LIST_TYPES = new Set(LIST_ENTITIES.map((s) => s.entity));

/** Ids per `Id in (...)` lookup — well under QBO's 1000-row page. */
const ID_CHUNK = 200;

/**
 * Of the given transaction ids, which have a TxnDate inside `range`?
 * Ids that no longer exist (deleted transactions still referenced by an
 * Attachable) simply don't come back, so they're excluded too.
 */
async function idsInRange(realmId, entity, ids, range) {
  const dateClauses = [];
  if (range?.start) dateClauses.push(`TxnDate >= '${range.start}'`);
  if (range?.end) dateClauses.push(`TxnDate <= '${range.end}'`);

  const inRange = new Set();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const chunk = ids.slice(i, i + ID_CHUNK);
    const idList = chunk.map((id) => `'${String(id).replace(/'/g, '')}'`).join(', ');
    const where = [`Id in (${idList})`, ...dateClauses].join(' and ');
    const qr = await qbo.query(realmId, `select Id from ${entity} where ${where} maxresults 1000`);
    for (const row of qr[entity] ?? []) inRange.add(String(row.Id));
  }
  return inRange;
}

/**
 * QBO exposes attachments through the Attachable entity. Each one carries an
 * AttachableRef array pointing at the transactions or records it is linked to,
 * so a single file can be attached in several places.
 *
 * Filtering Attachable by AttachableRef.EntityRef.Type is unreliable across
 * company files, so we page the whole list once and group locally. On files
 * with tens of thousands of attachments, swap this for a nightly job.
 *
 * `range` scopes by the **linked transaction's TxnDate** — the same scope the
 * Transactions card uses — not by when the file was uploaded. A receipt
 * uploaded today against a January invoice counts in January's period. The
 * upload date was the old behaviour and badly undercounted files whose
 * attachments were bulk-uploaded before the period started.
 *
 * Attachments on list records (customers, vendors, items…) and unlinked
 * attachments have no transaction date, so they're reported separately and
 * kept out of the period total.
 */
export async function fetchAttachments(realmId, { range, maxRecords = 20000 } = {}) {
  const rows = [];
  let start = 1;
  const pageSize = 1000;

  for (;;) {
    const qr = await qbo.query(
      realmId,
      `select * from Attachable startposition ${start} maxresults ${pageSize}`
    );
    const page = qr.Attachable ?? [];
    rows.push(...page);
    if (page.length < pageSize || rows.length >= maxRecords) break;
    start += pageSize;
  }

  // Collect every referenced transaction id per entity type, then resolve
  // which of them fall inside the period in a few `Id in (...)` lookups.
  const refIdsByType = new Map();
  for (const att of rows) {
    for (const ref of att.AttachableRef ?? []) {
      const type = ref.EntityRef?.type;
      const id = ref.EntityRef?.value;
      if (!type || !id || LIST_TYPES.has(type)) continue;
      if (!refIdsByType.has(type)) refIdsByType.set(type, new Set());
      refIdsByType.get(type).add(String(id));
    }
  }

  const scoped = Boolean(range?.start || range?.end);
  const inRangeByType = new Map();
  if (scoped) {
    for (const [type, ids] of refIdsByType) {
      try {
        inRangeByType.set(type, await idsInRange(realmId, type, [...ids], range));
      } catch (err) {
        // An entity that can't be queried (feature off, odd type) shouldn't
        // sink the scan — its links just don't count toward the period.
        logger.warn(`Attachment date lookup failed for ${type}: ${err.message}`);
        inRangeByType.set(type, new Set());
      }
    }
  }
  const isInPeriod = (type, id) => !scoped || (inRangeByType.get(type)?.has(String(id)) ?? false);

  const byType = new Map(ATTACHABLE_TYPES.map((t) => [t, { type: t, files: 0, links: 0 }]));
  let unlinked = 0;
  let listLinks = 0;
  // Attachments on transactions, but none of those transactions fall in the
  // period (or they no longer exist). Explains "File profile says 8, card says 0".
  let outsidePeriod = 0;
  let documents = 0;
  let notes = 0;
  let totalBytes = 0;
  let fileBytes = 0;

  for (const att of rows) {
    if (att.Size) fileBytes += Number(att.Size);

    const refs = att.AttachableRef ?? [];
    if (refs.length === 0) {
      unlinked += 1;
      continue;
    }

    const seen = new Set();
    let hasPeriodLink = false;
    let hasTxnLink = false;
    for (const ref of refs) {
      const type = ref.EntityRef?.type;
      const id = ref.EntityRef?.value;
      if (!type) continue;
      if (LIST_TYPES.has(type)) {
        listLinks += 1;
        continue;
      }
      hasTxnLink = true;
      if (!isInPeriod(type, id)) continue;
      hasPeriodLink = true;
      if (!byType.has(type)) byType.set(type, { type, files: 0, links: 0 });
      const bucket = byType.get(type);
      bucket.links += 1;
      if (!seen.has(type)) {
        bucket.files += 1;
        seen.add(type);
      }
    }

    if (hasTxnLink && !hasPeriodLink) outsidePeriod += 1;

    if (hasPeriodLink) {
      // An Attachable with no FileName is a note, not a document.
      if (att.FileName) documents += 1;
      else notes += 1;
      if (att.Size) totalBytes += Number(att.Size);
    }
  }

  const perEntity = [...byType.values()]
    .filter((b) => b.links > 0)
    .sort((a, b) => b.files - a.files);

  const totalLinks = perEntity.reduce((sum, b) => sum + b.links, 0);

  return {
    // The one attachment count shown everywhere (card, section, Excel):
    // distinct attachments with at least one link to a transaction dated
    // inside the period. A file linked to 3 in-period transactions counts
    // once — same unit as the File profile's all-time Attachable count, so
    // "since inception" lines up with it.
    total: documents + notes,
    // documents/notes/totalBytes: the same distinct set, split by kind.
    documents,
    notes,
    totalBytes,
    // Reference only — not shown in the UI.
    totalLinks,
    // Whole-file context, not period-scoped.
    totalAttachables: rows.length,
    fileBytes,
    listLinks,
    outsidePeriod,
    unlinked,
    truncated: rows.length >= maxRecords,
    perEntity,
  };
}

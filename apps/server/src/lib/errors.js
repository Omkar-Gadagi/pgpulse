// Human-readable message for any error, including ones with an empty .message.
// Example: when "localhost" resolves to both ::1 and 127.0.0.1 and both refuse
// the connection, Node throws an AggregateError whose own message is "" and
// the real reason (ECONNREFUSED) lives in err.errors[].
export function describeError(err) {
  if (!err) return 'Unknown error';
  if (err.message) return err.message;
  if (Array.isArray(err.errors) && err.errors.length > 0) {
    return describeError(err.errors[0]);
  }
  return err.code || String(err) || 'Unknown error';
}

const CONNECTION_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'EHOSTUNREACH', 'EPIPE',
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now (still starting up)
]);

/** True when an error means "couldn't talk to Postgres", not "the query was wrong". */
export function isConnectionError(err) {
  if (!err) return false;
  if (CONNECTION_CODES.has(err.code) || /^08/.test(err.code ?? '')) return true;
  if (Array.isArray(err.errors) && err.errors.some(isConnectionError)) return true;
  return /connection terminated|timeout exceeded when trying to connect|connection timeout/i.test(err.message ?? '');
}

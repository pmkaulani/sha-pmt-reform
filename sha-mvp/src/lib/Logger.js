// Structured prototype logging for local demonstration.
// This module does not provide certified audit or regulatory compliance.
// Uses console-based structured logging for the MVP.
// In production, replace with pino or Sentry integration.
//
// Prototype audit-retention metadata. Retention periods and lawful processing
// requirements require determination by the responsible data controller.
//
// In this browser-only demonstration, audit entries are written to console output
// and held in a bounded in-session memory array with optional manual JSON export.
// Reloading or closing the browser tab clears the session buffer; this is NOT a
// durable database or a legally reviewed retention implementation, and does not
// satisfy statutory retention requirements under the Data Protection Act, 2019.

export const AUDIT_RETENTION_NOTICE =
  "Prototype audit-retention metadata. Retention periods and lawful processing requirements require determination by the responsible data controller.";

const LOG_LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };
const CURRENT_LEVEL = LOG_LEVELS.INFO;

// Session-only buffer. Cleared on page reload. Not a database.
const auditBuffer = [];
const AUDIT_BUFFER_LIMIT = 5000; // guard against unbounded memory growth in a long session

function formatEntry(level, message, context = {}) {
  return {
    timestamp: new Date().toISOString(),
    level,
    service: 'sha-pmt-v2.1',
    message,
    ...context
  };
}

export const logger = {
  info(message, context) {
    if (CURRENT_LEVEL <= LOG_LEVELS.INFO) {
      console.log(JSON.stringify(formatEntry('INFO', message, context)));
    }
  },
  warn(message, context) {
    if (CURRENT_LEVEL <= LOG_LEVELS.WARN) {
      console.warn(JSON.stringify(formatEntry('WARN', message, context)));
    }
  },
  error(message, context) {
    if (CURRENT_LEVEL <= LOG_LEVELS.ERROR) {
      console.error(JSON.stringify(formatEntry('ERROR', message, context)));
    }
  },
  audit(action, details) {
    // Audit logs are always emitted regardless of log level
    const entry = formatEntry('AUDIT', action, { audit: true, ...details });
    console.log(JSON.stringify(entry));
    auditBuffer.push(entry);
    if (auditBuffer.length > AUDIT_BUFFER_LIMIT) auditBuffer.shift();
  },
  // Manual stopgap only — see the file-level note above. A real deployment
  // needs a backend receiving these over an authenticated API, not a person
  // remembering to click a download button.
  getSessionAuditBuffer() {
    return [...auditBuffer];
  },
  downloadSessionAuditLog() {
    if (typeof document === 'undefined') return; // no-op outside the browser
    const blob = new Blob([JSON.stringify(auditBuffer, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sha-pmt-session-audit-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
};

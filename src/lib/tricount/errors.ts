/**
 * A sync failure whose message is written for the person and shown verbatim
 * (unlike other sync errors, which are laundered). Put raw detail in `cause`:
 * it is logged, never shown.
 */
export class UserFacingSyncError extends Error {}

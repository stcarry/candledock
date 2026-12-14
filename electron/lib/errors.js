'use strict';
/** An error whose message is meant for the user (shown in a toast). */
class UserError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'UserError';
    this.code = code;
  }
}
module.exports = { UserError };

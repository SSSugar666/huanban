'use strict';
// launchd acknowledges bootout before the label is fully released. Retry
// only that known EIO handoff, with a deadline; other failures stay visible.
async function registerAgent(
  register,
  { handoff = false, delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {},
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return register();
    } catch (error) {
      if (!handoff || error.exitStatus !== 5 || attempt >= 20) throw error;
      await delay(300);
    }
  }
}
module.exports = { registerAgent };

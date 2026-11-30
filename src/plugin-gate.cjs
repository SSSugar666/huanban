'use strict';

class PluginGate {
  constructor({ readInstalled, onChange = () => {}, ttl = 1000 }) {
    this.readInstalled = readInstalled;
    this.onChange = onChange;
    this.ttl = ttl;
    this.enabled = false;
    this.known = false;
    this.at = 0;
    this.generation = 0;
    this.pending = null;
  }
  publish(enabled, known) {
    const changed = this.enabled !== enabled || this.known !== known;
    this.enabled = enabled;
    this.known = known;
    if (changed) this.onChange({ enabled, known });
  }
  invalidate() {
    this.generation++;
    this.pending = null;
    this.at = 0;
    this.publish(false, false);
  }
  async refresh(force = false) {
    if (this.pending) return this.pending;
    if (!force && this.known && Date.now() - this.at < this.ttl) return this.enabled;
    const generation = this.generation;
    const run = (async () => {
      try {
        const result = await this.readInstalled();
        if (!Array.isArray(result?.marketplaces) || result.marketplaceLoadErrors?.length)
          throw Error('PLUGIN_STATE_UNKNOWN');
        const matches = result.marketplaces
          .flatMap((m) => m.plugins ?? [])
          .filter((p) => p.name === 'codex-account-menu' && p.installed === true);
        const enabled = matches.length === 1 && matches[0].enabled === true;
        if (generation === this.generation) {
          this.at = Date.now();
          this.publish(enabled, true);
        }
      } catch {
        if (generation === this.generation) this.publish(false, false);
      }
      return this.enabled;
    })();
    this.pending = run;
    try {
      return await run;
    } finally {
      if (this.pending === run) this.pending = null;
    }
  }
  async requireEnabled() {
    if (!(await this.refresh(true))) throw Error('PLUGIN_DISABLED');
  }
}
module.exports = { PluginGate };

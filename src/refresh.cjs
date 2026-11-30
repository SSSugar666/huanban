'use strict';
const vault = require('./vault.cjs');
globalThis[Symbol.for('cam.refresh')] = (params) => vault.refresh(params);

'use strict';
// SetForegroundWindow can be denied by Windows even after a window has been
// restored successfully. A hidden/missing/hung window is a different result.
function restoreResult(code){
  if(code===0||code===4)return {visible:true,foreground:code===0};
  const error=Error(code===3?'MANAGED_WINDOW_MISSING':code===5?'MANAGED_WINDOW_UNRESPONSIVE':'MANAGED_WINDOW_RESTORE_UNCONFIRMED');
  error.preserveSession=true;throw error;
}
module.exports={restoreResult};

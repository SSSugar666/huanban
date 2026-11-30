'use strict';
const fs=require('node:fs'),path=require('node:path');
function validTarget(target){return Number.isInteger(target?.pid)&&target.pid>0&&/^[1-9]\d{16,18}$/.test(target.ticks);}
function eligible(snapshot,info,target,now=Date.now()){
  return validTarget(target)&&snapshot?.path?.toLowerCase()===info.appExe.toLowerCase()&&snapshot.ticks===target.ticks&&snapshot.session===snapshot.currentSession&&!/--user-data-dir(?:=|\s)/i.test(snapshot.commandLine||'')&&Number.isFinite(snapshot.started)&&now>=snapshot.started&&now-snapshot.started<=30000;
}
function managed(activeFile,sessions,snapshot,target){
  try{
    const active=JSON.parse(fs.readFileSync(activeFile,'utf8')),planPath=path.resolve(active.plan);
    if(path.dirname(path.dirname(planPath))!==path.resolve(sessions)||!path.basename(path.dirname(planPath)).startsWith('session-')||path.basename(planPath)!=='runtime-plan.json')return false;
    for(let current=planPath;current!==path.dirname(current);current=path.dirname(current))if(fs.existsSync(current)&&fs.lstatSync(current).isSymbolicLink())return false;
    const plan=JSON.parse(fs.readFileSync(planPath,'utf8'));
    // Preserve a running older version: an update takes effect on the next
    // launch, never by automatically replacing an already managed GUI.
    return plan.probe!==true&&plan.guiPid===target.pid&&plan.appExe.toLowerCase()===snapshot.path.toLowerCase()&&plan.guiCreated===snapshot.created&&active.guiCreated===snapshot.created;
  }catch{return false;}
}
async function inspect(powershell,target,fastInspect){
  if(!validTarget(target))throw Error('INVALID_AUTO_TARGET');
  if(fastInspect)return fastInspect(target.pid);
  return powershell(`$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;$w=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$p.pid);if($w){$v=Get-Process -Id ([int]$p.pid) -ErrorAction Stop;@{path=$w.ExecutablePath;commandLine=$w.CommandLine;ticks=$v.StartTime.ToUniversalTime().Ticks.ToString();started=([DateTimeOffset]$v.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds();created=$w.CreationDate.ToUniversalTime().ToString('o');session=$v.SessionId;currentSession=(Get-Process -Id $PID).SessionId}|ConvertTo-Json -Compress}`,target);
}
module.exports={validTarget,eligible,managed,inspect};

// Use only the selected controller's fresh diagnosis, never its offline model pose.
export function viewerJobStatus(state,now=Date.now()){
  const device=state.devices?.find(item=>item.id===state.activeId);
  const sample=state.engineering?.sample||{};
  const connected=state.connection?.connected??state.connection?.state==='online';
  const fresh=connected&&['good','partial'].includes(sample.quality)&&now-Date.parse(sample.finished||sample.at)<Math.max(5000,(sample.intervalMs||1000)*3);
  const job=fresh?sample.job:undefined;
  return {robot:device?.name||'Kein Roboter ausgewählt',name:job?.name||'Unbekannt',step:job?.step??'—',line:job?.line??'—',quality:!connected?'Offline':!fresh?'Keine aktuellen Werte':job?'Live':'Job nicht verfügbar'};
}

export function viewerJobText(state,now=Date.now()){
  const source=state.engineering?.activeJob,status=viewerJobStatus(state,now);
  const matches=source?.name?.toUpperCase()===String(status.name).toUpperCase();
  const activeLine=status.quality==='Live'&&matches&&Number.isInteger(status.line)?source?.instructions?.find(item=>item.controllerLine===status.line)?.line:undefined;
  return {source,activeLine};
}

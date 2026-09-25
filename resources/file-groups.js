(function (root) {
  'use strict';
  const types = [['JBI', 'Jobs'], ['DAT', 'Daten'], ['CND', 'Bedingungen'], ['PRM', 'Parameter'], ['SYS', 'Systemdateien'], ['LST', 'Listen']];
  function groupFiles(files) {
    const groups = new Map(types.map(([id, label]) => [id, { id, label: `${label} (${id})`, files: [] }]));
    groups.set('other', { id: 'other', label: 'Sonstige Dateien', files: [] });
    for (const file of files) {
      const extension = /\.([^.]+)$/.exec(file.name)?.[1].toUpperCase();
      (groups.get(extension) || groups.get('other')).files.push(file);
    }
    return [...groups.values()].filter(group => group.files.length).map(group => ({ ...group, files: [...group.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) }));
  }
  if (typeof module === 'object' && module.exports) module.exports = { groupFiles };
  else root.InformFileGroups = { groupFiles };
})(typeof globalThis === 'object' ? globalThis : this);

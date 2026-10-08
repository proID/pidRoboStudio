'use strict';

// SY in the instruction header marks a system job; names such as SYS_* do not.
// Reset at each /JOB so concatenated exports cannot leak their job type.
function systemJobFlags(lines) {
  let systemJob = false, instructionHeader = false;
  return lines.map(line => {
    if (/^\s*\/JOB\s*$/i.test(line)) { systemJob = false; instructionHeader = false; }
    if (/^\s*\/\/(?!\/)/.test(line)) instructionHeader = /^\s*\/\/INST\s*$/i.test(line);
    if (instructionHeader) {
      const attr = /^\s*\/\/\/ATTR\s+([^\r\n]+)$/i.exec(line);
      if (attr) systemJob = attr[1].split(',').some(value => value.trim().toUpperCase() === 'SY');
      if (line.trim() && !/^\s*\//.test(line)) instructionHeader = false;
    }
    return systemJob;
  });
}

module.exports = { systemJobFlags };

'use strict';

// Compare raw bytes from the first NOP line onward. Latin-1 keeps byte offsets
// intact for UTF-8 and controller encodings; no instruction text is normalized.
function jobBody(bytes) {
  const match = /(?:^|\n)[ \t]*NOP(?=[ \t\r\n']|$)/.exec(bytes.toString('latin1'));
  return match ? bytes.subarray(match.index + (match[0].startsWith('\n') ? 1 : 0)) : undefined;
}

function compareContent(name, online, offline) {
  if (!online || !offline) return { equal: false, headerOnly: false };
  if (online.equals(offline)) return { equal: true, headerOnly: false };
  if (/\.JBI$/i.test(name)) {
    const a = jobBody(online), b = jobBody(offline);
    if (a && b && a.equals(b)) return { equal: true, headerOnly: true };
  }
  return { equal: false, headerOnly: false };
}
module.exports = { compareContent };

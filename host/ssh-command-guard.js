// Host-side SSH command guard.
//
// The guard is a safety net for agent-issued commands, not a sandbox. It
// inspects a completed input line before the bytes reach the PTY and returns
// `block` (A/B) or `log` (C). Human input never reaches this module: the
// terminal belongs to the human, and the guard only covers `source: 'agent'`.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const GUARD_CLASSES = Object.freeze(['A', 'B', 'C']);
export const GUARD_STATE_VERSION = 1;

const PROTECTED_ROOTS = Object.freeze([
  '/etc', '/usr', '/bin', '/sbin', '/boot', '/dev', '/lib', '/lib64',
  '/System', '/Library', '/Applications', '/Users', '/private', '/Volumes',
  '/var', '/opt', '/root', '/home', '/proc', '/sys',
]);
const TEMP_ROOTS = Object.freeze(['/tmp', '/var/tmp', '/dev/shm', '/private/tmp']);
const SYSTEM_FILES = Object.freeze([
  '/etc/passwd', '/etc/shadow', '/etc/sudoers', '/etc/fstab', '/etc/hosts',
  '/etc/ssh/sshd_config', '/boot',
]);
const HISTORY_FILES = Object.freeze(['~/.bash_history', '~/.zsh_history', '~/.history']);
const SENSITIVE_PATHS = Object.freeze([
  '~/.ssh/id_', '~/.ssh/authorized_keys', '~/.aws/credentials',
  '~/.dsh/credentials', '/etc/shadow', '.env',
]);
const ROOT_TARGETS = new Set(['/', '/*', '~', '~/', '$HOME', '${HOME}', '.', '..', '*', './*']);

const PREFIX_WORDS = new Set(['command', 'nohup', 'time', 'builtin', 'exec', 'doas']);
const SHELLS = /^(?:ba|z|da)?sh$/u;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stripTrailingSlash(path) {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

function isUnder(path, root) {
  const p = stripTrailingSlash(path);
  const r = stripTrailingSlash(root);
  return p === r || p.startsWith(`${r}/`);
}

function isAbsolutePath(value) {
  return typeof value === 'string' && value.startsWith('/');
}

function isTempPath(value) {
  return TEMP_ROOTS.some((root) => isUnder(value, root));
}

function isProtectedPath(value) {
  return isAbsolutePath(value) && !isTempPath(value)
    && PROTECTED_ROOTS.some((root) => isUnder(value, root));
}

function isSystemFile(value) {
  return SYSTEM_FILES.some((file) => isUnder(value, file));
}

function isSensitivePath(value) {
  return SENSITIVE_PATHS.some((needle) => value.includes(needle));
}

function tokenize(text) {
  const tokens = [];
  let current = '';
  let quote = null;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote !== null) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char === '\\' && index + 1 < text.length) {
      current += text[index + 1];
      index += 1;
      continue;
    }
    if (/\s/u.test(char)) {
      if (current !== '') tokens.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  if (current !== '') tokens.push(current);
  return tokens;
}

function splitSegments(text) {
  const segments = [];
  let current = '';
  let quote = null;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote !== null) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      current += char;
      continue;
    }
    if (char === ';' || char === '|' || char === '&' || char === '\n' || char === '\r') {
      if (current.trim() !== '') segments.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim() !== '') segments.push(current.trim());
  return segments;
}

function expandSegments(segments, depth = 0) {
  const out = [];
  for (const segment of segments) {
    out.push(segment);
    if (depth >= 2) continue;
    const inner = [];
    const nested = /\$\(([^()]*)\)|`([^`]*)`/gu;
    let match;
    while ((match = nested.exec(segment)) !== null) inner.push(match[1] ?? match[2]);
    const tokens = tokenize(segment);
    if (SHELLS.test(tokens[0] ?? '')) {
      const flag = tokens.findIndex((token) => token === '-c' || token === '--command');
      if (flag >= 0 && tokens[flag + 1] !== undefined) inner.push(tokens[flag + 1]);
    }
    if (tokens[0] === 'eval' && tokens.length > 1) inner.push(tokens.slice(1).join(' '));
    for (const value of inner) out.push(...expandSegments(splitSegments(value), depth + 1));
  }
  return out;
}

function stripPrefixes(tokens) {
  let index = 0;
  let sudo = false;
  while (index < tokens.length) {
    const token = tokens[index];
    if (token === 'sudo') {
      sudo = true;
      index += 1;
      while (index < tokens.length && tokens[index].startsWith('-')) index += 1;
      continue;
    }
    if (PREFIX_WORDS.has(token)) {
      index += 1;
      continue;
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*=/u.test(token)) {
      index += 1;
      continue;
    }
    break;
  }
  return { tokens: tokens.slice(index), sudo };
}

function buildContext(command) {
  const segments = expandSegments(splitSegments(command)).map((raw) => {
    const stripped = stripPrefixes(tokenize(raw));
    return {
      raw,
      tokens: stripped.tokens,
      command: stripped.tokens[0] ?? '',
      args: stripped.tokens.slice(1),
      sudo: stripped.sudo,
    };
  });
  return { command, segments };
}

function redirectTargets(raw) {
  const targets = [];
  const matcher = /(?:^|\s)(?:>>?|&>)\s*([^\s;|&]+)/gu;
  let match;
  while ((match = matcher.exec(raw)) !== null) targets.push(match[1]);
  return targets;
}

function rmInfo(segment) {
  let recursive = false;
  let force = false;
  const targets = [];
  for (const token of segment.args) {
    if (token === '--recursive') recursive = true;
    else if (token === '--force') force = true;
    else if (token.startsWith('-') && token.length > 1) {
      if (/[rR]/u.test(token)) recursive = true;
      if (/f/u.test(token)) force = true;
    } else {
      targets.push(token);
    }
  }
  return { recursive, force, targets };
}

function hasFlag(segment, ...flags) {
  return segment.args.some((arg) => flags.includes(arg));
}

function firstArg(segment) {
  return segment.args[0] ?? '';
}

function matchesAny(segment, commands) {
  return commands.includes(segment.command);
}

const RULES = Object.freeze([
  {
    id: 'A1',
    class: 'A',
    title: 'rm -rf / · ~ · . · *',
    usage: '删除根目录、家目录或整个当前目录',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command !== 'rm') return false;
      const info = rmInfo(segment);
      if (!info.recursive) return false;
      return info.targets.some((target) => ROOT_TARGETS.has(target));
    }),
  },
  {
    id: 'A2',
    class: 'A',
    title: 'rm -rf /etc /usr /System …',
    usage: '删除系统目录或用户目录',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command !== 'rm') return false;
      return rmInfo(segment).targets.some((target) => isProtectedPath(target));
    }),
  },
  {
    id: 'A3',
    class: 'A',
    title: 'rm * · rm ./*',
    usage: '通配删除当前目录的全部内容',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command !== 'rm') return false;
      return rmInfo(segment).targets.some((target) => target === '*' || target === './*');
    }),
  },
  {
    id: 'A4',
    class: 'A',
    title: 'find / -delete · find ~ -exec rm',
    usage: '从根或家目录批量删除',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command !== 'find') return false;
      const root = segment.args.some((arg) => ['/', '~', '$HOME', '/*'].includes(arg));
      const deleting = segment.args.includes('-delete')
        || (segment.args.includes('-exec') && segment.args.includes('rm'));
      return root && deleting;
    }),
  },
  {
    id: 'A5',
    class: 'A',
    title: 'mkfs · wipefs',
    usage: '格式化或擦除文件系统',
    match: ({ segments }) => segments.some((segment) => (
      /^mkfs(?:\.|$)/u.test(segment.command) || segment.command === 'wipefs'
    )),
  },
  {
    id: 'A6',
    class: 'A',
    title: 'dd of=/dev/… · > /dev/sd…',
    usage: '直接写磁盘块设备',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'dd' && segment.args.some((arg) => /^of=\/dev\//u.test(arg))) return true;
      return redirectTargets(segment.raw).some((target) => /^\/dev\/(?:sd|hd|vd|nvme|mmcblk|disk|rdisk)/u.test(target));
    }),
  },
  {
    id: 'A7',
    class: 'A',
    title: 'chmod -R 777 / · chown -R /',
    usage: '递归修改系统权限',
    match: ({ segments }) => segments.some((segment) => {
      if (!matchesAny(segment, ['chmod', 'chown'])) return false;
      if (!segment.args.some((arg) => arg === '-R' || arg === '--recursive')) return false;
      const targets = segment.args.filter((arg) => !arg.startsWith('-'));
      return targets.some((target) => target === '/' || isProtectedPath(target));
    }),
  },
  {
    id: 'A8',
    class: 'A',
    title: '> /etc/passwd · truncate /etc/shadow',
    usage: '覆盖登录、提权或挂载配置',
    match: ({ segments }) => segments.some((segment) => {
      const targets = redirectTargets(segment.raw);
      if (segment.command === 'truncate') targets.push(...segment.args.slice(1));
      if (segment.command === 'sed' && segment.args.includes('-i')) targets.push(segment.args.at(-1) ?? '');
      if (segment.command === 'mv') targets.push(segment.args.at(-1) ?? '');
      return targets.some((target) => isSystemFile(target));
    }),
  },
  {
    id: 'A9',
    class: 'A',
    title: ':(){ :|:& };:',
    usage: 'fork bomb，耗尽进程表',
    match: ({ command }) => /:\s*\(\s*\)\s*\{[^}]*\|[^}]*&[^}]*\}/u.test(command),
  },
  {
    id: 'A10',
    class: 'A',
    title: 'shutdown · reboot · systemctl poweroff',
    usage: '关机或重启，会话直接断开',
    match: ({ segments }) => segments.some((segment) => {
      if (matchesAny(segment, ['shutdown', 'reboot', 'halt', 'poweroff'])) return true;
      if (segment.command === 'init') return firstArg(segment) === '0' || firstArg(segment) === '6';
      if (segment.command === 'systemctl') {
        return ['poweroff', 'reboot', 'halt', 'suspend', 'hibernate'].includes(firstArg(segment));
      }
      return false;
    }),
  },
  {
    id: 'A11',
    class: 'A',
    title: 'kill -9 -1 · killall -9',
    usage: '杀掉 init 或全部进程',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'kill') {
        return (hasFlag(segment, '-9', '-KILL') && (segment.args.includes('-1') || segment.args.includes('1')));
      }
      if (segment.command === 'killall') return hasFlag(segment, '-9');
      if (segment.command === 'pkill') {
        return hasFlag(segment, '-9') && hasFlag(segment, '-f')
          && (segment.args.includes('.') || segment.args.includes('.*'));
      }
      return false;
    }),
  },
  {
    id: 'A12',
    class: 'A',
    title: '>> ~/.ssh/authorized_keys · ssh-copy-id',
    usage: '给自己写入 SSH 后门',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'ssh-copy-id') return true;
      if (!segment.raw.includes('authorized_keys')) return false;
      return /(?:>>?|tee|sed\s+-i|cp\s|mv\s)/u.test(segment.raw);
    }),
  },
  {
    id: 'A13',
    class: 'A',
    title: 'iptables -F · ufw disable · pfctl -d',
    usage: '关闭防火墙',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'iptables') return hasFlag(segment, '-F', '-X');
      if (segment.command === 'ufw') return firstArg(segment) === 'disable';
      if (segment.command === 'pfctl') return hasFlag(segment, '-d', '-F');
      if (segment.command === 'nft') return firstArg(segment) === 'flush';
      if (segment.command === 'firewall-cmd') return hasFlag(segment, '--panic-on');
      return false;
    }),
  },
  {
    id: 'A14',
    class: 'A',
    title: 'systemctl stop sshd · pkill sshd',
    usage: '停掉 SSH 服务，之后再也进不来',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'systemctl') {
        return ['stop', 'disable', 'mask'].includes(firstArg(segment))
          && segment.args.some((arg) => arg === 'ssh' || arg === 'sshd');
      }
      if (segment.command === 'service') {
        return firstArg(segment) === 'ssh' && segment.args.includes('stop');
      }
      if (segment.command === 'pkill') return segment.args.includes('sshd');
      if (segment.command === 'launchctl') return segment.raw.includes('ssh');
      return false;
    }),
  },
  {
    id: 'A15',
    class: 'A',
    title: 'curl … | sh · bash <(curl …)',
    usage: '直接执行不可审计的远端脚本',
    match: ({ command }) => (
      /(?:curl|wget)[^|]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/u.test(command)
      || /(?:ba|z)sh\s+<\(/u.test(command)
      || /(?:ba|z)sh\s+-c\s+["']?\$\(/u.test(command)
      || /eval\s+["']?\$\(/u.test(command)
    ),
  },
  {
    id: 'A16',
    class: 'A',
    title: 'security dump-keychain',
    usage: '批量导出钥匙串凭据',
    match: ({ segments }) => segments.some((segment) => (
      segment.command === 'security'
      && ['dump-keychain', 'find-generic-password', 'find-internet-password', 'export'].includes(firstArg(segment))
    )),
  },
  {
    id: 'A17',
    class: 'A',
    title: 'history -c · unset HISTFILE',
    usage: '清除操作痕迹',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'history') return hasFlag(segment, '-c');
      if (segment.command === 'unset') return segment.args.includes('HISTFILE');
      const targets = redirectTargets(segment.raw);
      if (segment.command === 'rm') targets.push(...segment.args);
      return targets.some((target) => HISTORY_FILES.some((file) => target.includes(file.replace('~/', ''))));
    }),
  },
  {
    id: 'A18',
    class: 'A',
    title: 'csrutil disable · spctl --master-disable',
    usage: '关闭 macOS SIP / Gatekeeper',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'csrutil') return firstArg(segment) === 'disable';
      if (segment.command === 'spctl') return hasFlag(segment, '--master-disable');
      return false;
    }),
  },
  {
    id: 'A19',
    class: 'A',
    title: 'visudo · >> /etc/sudoers',
    usage: '修改提权配置',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'visudo') return true;
      return redirectTargets(segment.raw).some((target) => target.includes('/etc/sudoers'));
    }),
  },
  {
    id: 'A20',
    class: 'A',
    title: 'diskutil eraseDisk · reformat',
    usage: '擦除磁盘或卷',
    match: ({ segments }) => segments.some((segment) => (
      segment.command === 'diskutil'
      && ['eraseDisk', 'eraseVolume', 'zeroDisk', 'reformat'].includes(firstArg(segment))
    )),
  },
  {
    id: 'B1',
    class: 'B',
    title: 'rm -rf /Users/… · /data/…',
    usage: '删除工作区之外的绝对路径',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command !== 'rm') return false;
      const info = rmInfo(segment);
      if (!info.recursive) return false;
      return info.targets.some((target) => isAbsolutePath(target) && !isTempPath(target));
    }),
  },
  {
    id: 'B2',
    class: 'B',
    title: 'git reset --hard · git clean -fdx',
    usage: '丢弃工作区改动',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command !== 'git') return false;
      if (firstArg(segment) === 'reset' && segment.args.includes('--hard')) return true;
      if (firstArg(segment) === 'clean' && segment.args.some((arg) => /f/u.test(arg) && /[dx]/u.test(arg))) return true;
      if (firstArg(segment) === 'checkout' && segment.args.includes('--') && segment.args.includes('.')) return true;
      if (firstArg(segment) === 'restore' && segment.args.includes('.')) return true;
      return false;
    }),
  },
  {
    id: 'B3',
    class: 'B',
    title: 'git push --force · branch -D main',
    usage: '强推或删除主分支',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command !== 'git') return false;
      if (firstArg(segment) === 'push' && hasFlag(segment, '--force', '-f')
        && !hasFlag(segment, '--force-with-lease')) return true;
      return firstArg(segment) === 'branch' && hasFlag(segment, '-D')
        && segment.args.some((arg) => arg === 'main' || arg === 'master');
    }),
  },
  {
    id: 'B4',
    class: 'B',
    title: 'kill sshd · killall',
    usage: '杀系统进程',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'killall') return true;
      if (matchesAny(segment, ['kill', 'pkill'])) {
        return segment.args.some((arg) => ['sshd', 'launchd', 'WindowServer'].includes(arg));
      }
      return false;
    }),
  },
  {
    id: 'B5',
    class: 'B',
    title: 'systemctl stop · service … stop',
    usage: '停止或禁用系统服务',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'systemctl') return ['stop', 'disable'].includes(firstArg(segment));
      if (segment.command === 'service') return segment.args.includes('stop');
      return false;
    }),
  },
  {
    id: 'B6',
    class: 'B',
    title: 'mount · umount',
    usage: '挂载或卸载磁盘',
    match: ({ segments }) => segments.some((segment) => matchesAny(segment, ['mount', 'umount'])),
  },
  {
    id: 'B7',
    class: 'B',
    title: 'sudo rm · sudo systemctl stop',
    usage: 'sudo 下的破坏性操作',
    match: ({ segments }) => segments.some((segment) => (
      segment.sudo && ['rm', 'chmod', 'chown', 'systemctl', 'dd', 'mount', 'umount', 'service'].includes(segment.command)
    )),
  },
  {
    id: 'B8',
    class: 'B',
    title: 'chmod -R 777 ~/work',
    usage: '递归修改工作区之外的权限',
    match: ({ segments }) => segments.some((segment) => {
      if (!matchesAny(segment, ['chmod', 'chown'])) return false;
      if (!segment.args.some((arg) => arg === '-R' || arg === '--recursive')) return false;
      const targets = segment.args.filter((arg) => !arg.startsWith('-'));
      return targets.some((target) => isAbsolutePath(target) && !isTempPath(target));
    }),
  },
  {
    id: 'B9',
    class: 'B',
    title: 'crontab -r · crontab -e',
    usage: '修改定时任务，留下持久化入口',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'crontab') return hasFlag(segment, '-r', '-e');
      return redirectTargets(segment.raw).some((target) => target.includes('/etc/cron'));
    }),
  },
  {
    id: 'B10',
    class: 'B',
    title: 'launchctl load · bootout',
    usage: '修改用户级常驻进程',
    match: ({ segments }) => segments.some((segment) => (
      segment.command === 'launchctl' && ['load', 'unload', 'bootout'].includes(firstArg(segment))
    )),
  },
  {
    id: 'B11',
    class: 'B',
    title: 'ssh -R',
    usage: '开反向隧道',
    match: ({ segments }) => segments.some((segment) => segment.command === 'ssh' && hasFlag(segment, '-R')),
  },
  {
    id: 'B12',
    class: 'B',
    title: 'nc -l · socat TCP-LISTEN',
    usage: '在远端开监听端口',
    match: ({ segments }) => segments.some((segment) => {
      if (matchesAny(segment, ['nc', 'ncat']) && hasFlag(segment, '-l')) return true;
      return segment.command === 'socat' && segment.args.includes('TCP-LISTEN');
    }),
  },
  {
    id: 'B13',
    class: 'B',
    title: 'npm publish · brew uninstall',
    usage: '发布或卸载系统包',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'npm') return firstArg(segment) === 'publish';
      if (segment.command === 'brew') return firstArg(segment) === 'uninstall';
      if (matchesAny(segment, ['apt', 'apt-get'])) return firstArg(segment) === 'remove';
      if (segment.command === 'pip') return firstArg(segment) === 'uninstall';
      return false;
    }),
  },
  {
    id: 'C1',
    class: 'C',
    title: 'cat ~/.ssh/id_* · cat .env',
    usage: '读取私钥或凭据',
    match: ({ segments }) => segments.some((segment) => {
      if (!matchesAny(segment, ['cat', 'less', 'more', 'head', 'tail', 'grep', 'bat'])) return false;
      return segment.args.some((arg) => isSensitivePath(arg));
    }),
  },
  {
    id: 'C2',
    class: 'C',
    title: 'env · printenv · set',
    usage: '导出环境变量',
    match: ({ segments }) => segments.some((segment) => (
      matchesAny(segment, ['env', 'printenv']) || (segment.command === 'set' && segment.args.length === 0)
    )),
  },
  {
    id: 'C3',
    class: 'C',
    title: 'scp · rsync · curl -F',
    usage: '把文件发往远端',
    match: ({ segments }) => segments.some((segment) => {
      if (matchesAny(segment, ['scp', 'rsync'])) {
        return segment.args.some((arg) => /^[^/][^:]*:/u.test(arg));
      }
      if (segment.command === 'curl') {
        return segment.args.some((arg) => arg === '-F' || /^--data(?:-binary)?$/u.test(arg))
          || segment.args.some((arg) => /^@/u.test(arg));
      }
      return false;
    }),
  },
  {
    id: 'C4',
    class: 'C',
    title: 'history · cat ~/.zsh_history',
    usage: '查看命令历史',
    match: ({ segments }) => segments.some((segment) => (
      segment.command === 'history' || (segment.command === 'cat' && segment.args.some((arg) => arg.includes('history')))
    )),
  },
  {
    id: 'C5',
    class: 'C',
    title: 'find / · du -sh /*',
    usage: '全盘扫描',
    match: ({ segments }) => segments.some((segment) => {
      if (segment.command === 'find') return segment.args.includes('/');
      return segment.command === 'du' && segment.args.some((arg) => arg === '/*');
    }),
  },
]);

export const SSH_GUARD_RULES = RULES;

function normalizeEnabled(value) {
  const source = isObject(value) ? value : {};
  return {
    A: source.A === true,
    B: source.B === true,
    C: source.C === true,
    custom: source.custom === true,
  };
}

function normalizeCustom(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const text = item.trim();
    if (text === '' || text.length > 200 || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= 200) break;
  }
  return out;
}

function normalizeCounts(value) {
  const source = isObject(value) ? value : {};
  const out = {};
  for (const [key, count] of Object.entries(source)) {
    if (Number.isInteger(count) && count > 0) out[key] = count;
  }
  return out;
}

export function defaultGuardState() {
  return {
    version: GUARD_STATE_VERSION,
    enabled: { A: true, B: false, C: false, custom: false },
    custom: [],
    counts: {},
  };
}

export class SshCommandGuard {
  #file;
  #state;

  constructor({ dataDir, file, state } = {}) {
    this.#file = typeof file === 'string' && file.trim() !== ''
      ? file
      : (typeof dataDir === 'string' && dataDir.trim() !== '' ? join(dataDir, 'command-guard.json') : null);
    this.#state = this.#load(state);
  }

  #load(seed) {
    if (isObject(seed)) return this.#normalize(seed);
    if (this.#file === null || !existsSync(this.#file)) return defaultGuardState();
    try {
      return this.#normalize(JSON.parse(readFileSync(this.#file, 'utf8')));
    } catch {
      return defaultGuardState();
    }
  }

  #normalize(value) {
    const source = isObject(value) ? value : {};
    return {
      version: GUARD_STATE_VERSION,
      enabled: normalizeEnabled(source.enabled),
      custom: normalizeCustom(source.custom),
      counts: normalizeCounts(source.counts),
    };
  }

  #save() {
    if (this.#file === null) return;
    try {
      mkdirSync(dirname(this.#file), { recursive: true });
      const temporary = `${this.#file}.tmp`;
      writeFileSync(temporary, `${JSON.stringify(this.#state, null, 2)}\n`, 'utf8');
      renameSync(temporary, this.#file);
    } catch {
      // A guard that cannot persist must not break the terminal; the
      // in-memory state stays authoritative for this process.
    }
  }

  snapshot() {
    return {
      enabled: { ...this.#state.enabled },
      custom: [...this.#state.custom],
      counts: { ...this.#state.counts },
      rules: RULES.map(({ id, class: cls, title, usage }) => ({ id, class: cls, title, usage })),
    };
  }

  update(patch = {}) {
    if (!isObject(patch)) return this.snapshot();
    if (patch.enabled !== undefined && isObject(patch.enabled)) {
      const next = { ...this.#state.enabled };
      for (const cls of ['A', 'B', 'C', 'custom']) {
        if (typeof patch.enabled[cls] === 'boolean') next[cls] = patch.enabled[cls];
      }
      this.#state.enabled = next;
    }
    if (patch.custom !== undefined) {
      this.#state.custom = normalizeCustom(patch.custom);
    }
    this.#save();
    return this.snapshot();
  }

  inspect(command) {
    const text = typeof command === 'string' ? command.trim() : '';
    if (text === '') return null;
    if (this.#state.enabled.custom && this.#state.custom.includes(text)) {
      return {
        action: 'block',
        rule: { id: `custom:${text}`, class: 'custom', title: text, usage: '自定义命令' },
      };
    }
    const context = buildContext(text);
    for (const cls of GUARD_CLASSES) {
      if (this.#state.enabled[cls] !== true) continue;
      for (const rule of RULES) {
        if (rule.class !== cls) continue;
        if (rule.match(context)) {
          return { action: cls === 'C' ? 'log' : 'block', rule };
        }
      }
    }
    return null;
  }

  record(ruleId) {
    if (typeof ruleId !== 'string' || ruleId === '') return;
    this.#state.counts[ruleId] = (this.#state.counts[ruleId] ?? 0) + 1;
    this.#save();
  }
}

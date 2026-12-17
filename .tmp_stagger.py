import re
from pathlib import Path

ROOT = Path('src')

def add_import(path: Path, rel_import: str) -> bool:
    text = path.read_text(encoding='utf-8')
    if rel_import in text:
        return False
    lines = text.splitlines(keepends=True)
    last_import = -1
    for i, line in enumerate(lines[:120]):
        s = line.strip()
        if s.startswith('import ') or (last_import >= 0 and re.match(r"^(type )?[\w{},*\s]+\s+from\s+'", s)):
            last_import = i
            if s.endswith(';'):
                last_import = i
        elif last_import >= 0 and s and not s.startswith('//'):
            # Stop once a non-import statement appears after the import block.
            if not s.startswith('import') and not s.startswith('}') and not s.startswith('from') and not s.startswith('*'):
                break
    # Simpler robust approach: last line in first 120 that ends an import statement.
    for i, line in enumerate(lines[:120]):
        if re.match(r"^(import\b.*\bfrom\s+'[^']+'|import\s+'[^']+'|import\b.*from\s+'[^']+');\s*$", line.strip()):
            last_import = i
    lines.insert(last_import + 1, f"import {{ StaggerView }} from '{rel_import}';\n")
    path.write_text(''.join(lines), encoding='utf-8')
    return True

def find_close(lines, open_idx, start_col):
    depth = 1
    token_re = re.compile(r'<div\b|</div>')
    pos = start_col
    idx = open_idx
    while idx < len(lines):
        line = lines[idx]
        for m in token_re.finditer(line, pos):
            if m.group(0) == '<div' or m.group(0).startswith('<div'):
                depth += 1
            else:
                depth -= 1
                if depth == 0:
                    return idx, m.start(), m.end()
        pos = 0
        idx += 1
    raise RuntimeError(f'No matching close for line {open_idx + 1}')

def convert_root(path: Path, line_no: int, new_open: str, rel_import: str):
    if add_import(path, rel_import):
        line_no += 1
    lines = path.read_text(encoding='utf-8').splitlines(keepends=True)
    idx = line_no - 1
    line = lines[idx]
    col = line.find('<div')
    if col < 0:
        raise RuntimeError(f'No <div on line {line_no} of {path}: {line!r}')
    close_idx, close_start, close_end = find_close(lines, idx, col + 4)
    lines[close_idx] = lines[close_idx][:close_start] + '</StaggerView>' + lines[close_idx][close_end:]
    # Replace opening tag name on the root line.
    lines[idx] = line[:col] + new_open + line[line.find('>', col) + 1:]
    path.write_text(''.join(lines), encoding='utf-8')

def wrap_main(path: Path, main_marker: str, rel_import: str):
    text = path.read_text(encoding='utf-8')
    if '<StaggerView' in text:
        return
    add_import(path, rel_import)
    text = path.read_text(encoding='utf-8')
    if main_marker not in text:
        raise RuntimeError(f'Main marker not found in {path}')
    open_tag = '<StaggerView key={section} className="space-y-6">'
    # Find the main open tag line, insert wrapper after it.
    marker_pos = text.index(main_marker)
    line_end = text.index('\n', marker_pos)
    new_text = text[:line_end + 1] + '        ' + open_tag + '\n' + text[line_end + 1:]
    lines = new_text.splitlines(keepends=True)
    # Find line containing open_tag.
    wrap_idx = next(i for i, l in enumerate(lines) if open_tag in l)
    close_idx, close_start, close_end = find_close(lines, wrap_idx, lines[wrap_idx].find(open_tag) + len(open_tag))
    lines[close_idx] = lines[close_idx][:close_start] + '</StaggerView>' + lines[close_idx][close_end:]
    path.write_text(''.join(lines), encoding='utf-8')

# Workspaces
wrap_main(ROOT / 'features/admin/AdminWorkspace.tsx',
          '<main className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">',
          '../../components/StaggerView')
wrap_main(ROOT / 'features/user/UserWorkspace.tsx',
          '<main className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">',
          '../../components/StaggerView')
convert_root(ROOT / 'features/manager/ManagerWorkspace.tsx', 1415,
             '<StaggerView key={section} className="space-y-5">',
             '../../components/StaggerView')
convert_root(ROOT / 'features/superadmin/SuperAdminLayout.tsx', 566,
             '<StaggerView key={section} className="mx-auto max-w-[1400px]">',
             '../../components/StaggerView')

# Dashboard panel roots
convert_root(ROOT / 'features/dashboards/ManagerDashboardPanels.tsx', 215,
             '<StaggerView className="space-y-5 sm:space-y-6">',
             '../../components/StaggerView')
convert_root(ROOT / 'features/dashboards/AdminDashboardPanels.tsx', 273,
             '<StaggerView className="space-y-5 sm:space-y-6">',
             '../../components/StaggerView')
convert_root(ROOT / 'features/dashboards/UserDashboardPanels.tsx', 190,
             '<StaggerView className="space-y-5 sm:space-y-6">',
             '../../components/StaggerView')

# Super admin pages
convert_root(ROOT / 'features/superadmin/PlatformDashboard.tsx', 90,
             '<StaggerView className="space-y-4">', '../../components/StaggerView')
convert_root(ROOT / 'features/superadmin/PlatformFinancials.tsx', 69,
             '<StaggerView className="space-y-4">', '../../components/StaggerView')
convert_root(ROOT / 'features/superadmin/UserRoleAdmin.tsx', 180,
             '<StaggerView className="space-y-4">', '../../components/StaggerView')
convert_root(ROOT / 'features/superadmin/InfrastructureManager.tsx', 483,
             '<StaggerView className="space-y-4">', '../../components/StaggerView')
convert_root(ROOT / 'features/superadmin/DisputesCenter.tsx', 91,
             '<StaggerView className="space-y-4">', '../../components/StaggerView')
convert_root(ROOT / 'features/superadmin/SettingsProfile.tsx', 140,
             '<StaggerView className="space-y-5">', '../../components/StaggerView')

# Reports, settings, manager ops panels
convert_root(ROOT / 'features/reports/ReportsAnalyticsView.tsx', 327,
             '<StaggerView className="reports-print space-y-4">', '../../components/StaggerView')
convert_root(ROOT / 'features/manager/ManagerSettingsPanel.tsx', 107,
             '<StaggerView className="space-y-5">', '../../components/StaggerView')
convert_root(ROOT / 'features/manager/ManagerOpsPanels.tsx', 284,
             '<StaggerView className="space-y-4">', '../../components/StaggerView')
convert_root(ROOT / 'features/manager/ManagerOpsPanels.tsx', 819,
             '<StaggerView className="space-y-5">', '../../components/StaggerView')

print('done')

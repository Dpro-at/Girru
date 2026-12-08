import { departmentIcon, departmentName } from './agent-look';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

/** One department identity across chat, calls and paged participant lists. */
export function DepartmentBadge({ department, compact = false }: { department?: string | null; compact?: boolean }) {
 const name = department === undefined ? tr('agent.departmentUnavailable') : departmentName(department);
 return <span className="department-badge" data-compact={compact || undefined} title={name} aria-label={tr('agent.department', { name: String(name) })}><UiIcon name={departmentIcon(department)} size={12}/><span>{name}</span></span>;
}

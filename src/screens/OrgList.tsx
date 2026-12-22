import { customFields } from '../lib/store';
import { orgColumns } from '../ui/columns';
import { ListScreen } from '../ui/ListScreen';
import type { Org } from '../lib/types';

export function OrgList() {
  return (
    <ListScreen<Org>
      object="organizations"
      title="Organisations"
      columns={orgColumns(customFields.value)}
      defaultColumns={['name', 'type', 'country', 'city', 'sector']}
      defaultSort={{ field: 'name', dir: 'asc' }}
    />
  );
}

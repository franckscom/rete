import { customFields } from '../lib/store';
import { peopleColumns } from '../ui/columns';
import { ListScreen } from '../ui/ListScreen';
import type { Person } from '../lib/types';

export function PeopleList() {
  return (
    <ListScreen<Person>
      object="people"
      title="Contacts"
      columns={peopleColumns(customFields.value)}
      defaultColumns={['full_name', 'primary_org_name', 'segments', 'country', 'contact_language', 'lifecycle', 'link_strength', 'last_interaction_at']}
      defaultSort={{ field: 'full_name', dir: 'asc' }}
    />
  );
}

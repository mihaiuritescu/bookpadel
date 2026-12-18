import { isDeletedPerson } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';

type Person = { firstName: string; lastName: string };

/** People's names, with words of ours for who deleted their account. */
export function usePersonName() {
  const { t } = useI18n();
  return {
    isDeleted: (person: Person | null | undefined) => !!person && isDeletedPerson(person),
    fullNameOf: (person: Person) => (isDeletedPerson(person) ? t('player.deleted') : `${person.firstName} ${person.lastName}`),
    firstNameOf: (person: Person | null | undefined) =>
      person ? (isDeletedPerson(person) ? t('player.deleted') : person.firstName) : '',
    /** For a name that the API sent as one text. */
    nameOr: (name: string | null | undefined) => name || t('player.deleted'),
  };
}

import { uniqueId } from 'mithril-materialized';
import type { Labelled } from '../../models/data-model';
import type { InputOptions } from '../../utils';

export const measurePartnerField = (
  options: InputOptions[],
  label: string,
  addPartner: (partner: Labelled) => void
) => ({
  id: 'partners' as const,
  type: 'search_select' as const,
  multiple: true,
  className: 'col s8 m8',
  label,
  options,
  oncreateNewOption: (name: string) => {
    const partner = { id: uniqueId(), label: name };
    options.push(partner);
    addPartner(partner);
    return partner;
  },
});

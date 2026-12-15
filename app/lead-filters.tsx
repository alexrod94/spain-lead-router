import { es } from "@/lib/config";
import { cleanFilters, FILTER_KEYS, FILTER_OPTIONS, type LeadFilters } from "@/lib/routing";

// The firm's lead filters, as one line: "Dónde quiere vivir: Valencia · Tipo de visado: …".
export function filtersSummary(filters: LeadFilters | null | undefined): string {
  const parts = FILTER_KEYS.filter((k) => filters?.[k]?.length).map((k) => `${FILTER_OPTIONS[k].label}: ${filters![k]!.map(es).join(", ")}`);
  return parts.length ? parts.join(" · ") : "Todos los leads";
}

// Reads the checkboxes LeadFiltersForm posts.
export function filtersFromForm(formData: FormData): LeadFilters {
  return cleanFilters(Object.fromEntries(FILTER_KEYS.map((k) => [k, formData.getAll(k).map(String)])));
}

// One group of checkboxes per answer. Nothing ticked in a group = any answer.
export function LeadFiltersForm(props: {
  action: (formData: FormData) => void | Promise<void>;
  filters: LeadFilters | null | undefined;
  hidden?: Record<string, string>;
  submitLabel: string;
  idPrefix: string;
}) {
  return (
    <form action={props.action} className="lead-filters">
      {Object.entries(props.hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <div className="filters-grid">
        {FILTER_KEYS.map((key) => (
          <fieldset key={key}>
            <legend>{FILTER_OPTIONS[key].label}</legend>
            {FILTER_OPTIONS[key].options.map((o) => (
              <label className="filter-opt" key={o}>
                <input
                  id={`${props.idPrefix}-${key}-${o}`}
                  type="checkbox"
                  name={key}
                  value={o}
                  defaultChecked={!!props.filters?.[key]?.includes(o)}
                />
                {es(o)}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      <div className="row" style={{ marginTop: 14, alignItems: "center" }}>
        <button type="submit">{props.submitLabel}</button>
        <span className="small muted">Si no marcas nada en un grupo, recibes leads con cualquier respuesta.</span>
      </div>
    </form>
  );
}

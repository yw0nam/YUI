/** A service's reset: a text button closing its group. */

import { t } from "../../../../../ui/i18n";
import type { EndpointForm, ServiceId } from "./endpoint-form";

export function ResetRow<K extends string>({
  svc,
  form,
}: {
  svc: ServiceId;
  form: EndpointForm<K>;
}) {
  return (
    <div className="yui-row yui-row--action">
      <button
        className="yui-link-btn yui-svc-reset"
        type="button"
        data-svc-reset={svc}
        onClick={() => form.reset(svc)}
      >
        {t(`svc.reset_${svc}`)}
      </button>
    </div>
  );
}

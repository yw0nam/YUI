/** A service's reset: a text button closing its group. */

import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";
import type { EndpointForm, ServiceId } from "./use-field-form";

export function ResetRow<K extends string>({
  svc,
  form,
}: {
  svc: ServiceId;
  form: EndpointForm<K>;
}) {
  return (
    <div className="yui-row yui-row--action">
      <Button
        variant="link"
        className="yui-svc-reset"
        data-svc-reset={svc}
        onClick={() => form.reset(svc)}
      >
        {t(`svc.reset_${svc}`)}
      </Button>
    </div>
  );
}

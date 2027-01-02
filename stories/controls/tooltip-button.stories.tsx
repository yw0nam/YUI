import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../../src/ui/controls/button/button";
import { Tip, TooltipHost } from "../../src/ui/controls/tooltip/tooltip";
import { Glyph } from "../../src/ui/glyph/glyph";
import {
  CROSS_PATHS,
  DOTS_PATHS,
  ICON_ATTRS,
  PLUS_PATHS,
  REMOVE_PATHS,
  RENAME_PATHS,
} from "../../src/ui/glyph/glyph-markup";

const meta: Meta = {
  title: "Controls/Tooltip & Button",
};

export default meta;
type Story = StoryObj;

export const UtilityToolbar: Story = {
  render: () => (
    <TooltipHost>
      <div className="sb-yui-toolbar" role="toolbar" aria-label="Utility toolbar">
        <Tip text="Add from file">
          <Button variant="quiet" size="sm" iconOnly aria-label="Add from file">
            <Glyph attrs={ICON_ATTRS} paths={PLUS_PATHS} />
          </Button>
        </Tip>
        <Tip text="Rename">
          <Button variant="quiet" size="sm" iconOnly aria-label="Rename">
            <Glyph attrs={ICON_ATTRS} paths={RENAME_PATHS} />
          </Button>
        </Tip>
        <Tip text="More options">
          <Button variant="soft" size="sm" iconOnly aria-label="More options">
            <Glyph attrs={ICON_ATTRS} paths={DOTS_PATHS} />
          </Button>
        </Tip>
        <Tip text="Remove">
          <Button variant="danger" size="sm" iconOnly aria-label="Remove">
            <Glyph attrs={ICON_ATTRS} paths={REMOVE_PATHS} />
          </Button>
        </Tip>
        <Tip text="Close (disabled)">
          <Button variant="quiet" size="sm" iconOnly disabled aria-label="Close">
            <Glyph attrs={ICON_ATTRS} paths={CROSS_PATHS} />
          </Button>
        </Tip>
      </div>
    </TooltipHost>
  ),
};

export const ButtonVariants: Story = {
  render: () => (
    <TooltipHost>
      <div className="sb-yui-btn-row">
        <Button variant="soft">Soft</Button>
        <Button variant="primary">Primary</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="quiet">Quiet</Button>
        <Button variant="danger">Delete item</Button>
        <Button variant="link">Change key</Button>
        <Button variant="soft" disabled>
          Disabled
        </Button>
      </div>
    </TooltipHost>
  ),
};

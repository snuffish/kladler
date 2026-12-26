import { bridge } from "../bridge.js";
import { type PaletteContext, paletteItems } from "./items.js";
import { Palette } from "./Palette.js";
import { usePastRecords } from "./records.js";

/**
 * The palette, with past sessions' screens and records read as it opens. Its rows are made here, not in the window:
 * they name every setting, which nothing in the window's first paint needs.
 */
export function PaletteOverlay(props: {
  palette: Omit<PaletteContext, "records">;
  folder: string | null;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const records = usePastRecords(bridge().history, props.folder, props.onError);
  const { work } = props.palette;
  const offline = work.state !== "signed-out" && work.state !== "syncing" && work.offline;
  return (
    <Palette
      items={paletteItems({ ...props.palette, records })}
      devOps={bridge().items}
      acts={props.palette}
      offline={offline}
      onClose={props.onClose}
    />
  );
}

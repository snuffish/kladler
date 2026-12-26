import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type KeyboardEvent, useRef, useState } from "react";
import type { Mark } from "../../shared/marks.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { strokeMarks } from "../feedback/draw.js";
import { Ink, type Tool, useMarking } from "../feedback/marking.js";
import { modKey } from "../keys.js";

const mac = navigator.userAgent.includes("Macintosh");

/** Send feedback's line tools; its pins and boxes carry numbered notes, which a pasted image has no place for. */
const TOOLS: readonly { tool: Tool; label: string; key: string }[] = [
  { tool: "pen", label: "Pen", key: "P" },
  { tool: "arrow", label: "Arrow", key: "A" },
];

/**
 * A pasted image, open to draw on with Send feedback's Pen and Arrow, ⌘Z undoing the last line; Done (⌘↵) hands back
 * the drawn image to go in the pasted one's place, and Esc or Cancel keeps it as it was.
 */
export function ImageViewer(props: { src: string; alt: string; onDrawn: (file: File) => void; onClose: () => void }) {
  const { src, alt, onDrawn, onClose } = props;
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-image-viewer" aria-label={alt}>
        <Drawing
          src={src}
          alt={alt}
          close={(drawn) => {
            onClose();
            if (drawn) onDrawn(drawn);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** The image as a PNG file with `marks` drawn on it; `k` is the image's pixels per CSS pixel as it was shown. */
function drawn(img: HTMLImageElement, marks: Mark[], k: number): File {
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("This window can't draw on the image");
  g.drawImage(img, 0, 0);
  strokeMarks(g, marks, k);
  // Not `toBlob`, which waits up to seconds for the page to have nothing else to do.
  const [, png = ""] = canvas.toDataURL("image/png").split(",");
  if (!png) throw new Error("Couldn't save the drawing");
  return new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], "drawn.png", { type: "image/png" });
}

/** The image's pixels per CSS pixel as it is shown now; 1 before it is laid out, as the dialog opens. */
function scale(img: HTMLImageElement): number {
  const shown = img.getBoundingClientRect().width;
  return shown > 0 ? img.naturalWidth / shown : 1;
}

/** What a key does in the open image: ⌘↵ is Done, ⌘Z undoes the last line, and a tool's letter picks it. */
function keyOf(e: KeyboardEvent): "done" | "undo" | Tool | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  const key = e.key.toLowerCase();
  if (e.altKey || e.shiftKey) return null;
  if (mod) return key === "enter" ? "done" : key === "z" ? "undo" : null;
  if (e.metaKey || e.ctrlKey) return null;
  return TOOLS.find((t) => t.key.toLowerCase() === key)?.tool ?? null;
}

/** The open image with its tools; mounted while open, so each open starts with no lines. */
function Drawing({ src, alt, close }: { src: string; alt: string; close: (drawn: File | null) => void }) {
  const [tool, setTool] = useState<Tool>("pen");
  const [marks, setMarks] = useState<Mark[]>([]);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const image = useRef<HTMLImageElement>(null);
  const { drag, handlers } = useMarking(tool, image, (mark) => setMarks((m) => [...m, mark]));
  const undo = () => setMarks((m) => m.slice(0, -1));
  const done = () => {
    const img = image.current;
    if (!img || !size || marks.length === 0) return close(null);
    try {
      close(drawn(img, marks, scale(img)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const act = keyOf(e);
    if (act === "undo" || act === "done") e.preventDefault();
    if (act === "undo") undo();
    else if (act === "done") done();
    else if (act) setTool(act);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the dialog's keys, from whichever of its controls has focus.
    <div className="kd-image-draw-keys" onKeyDown={onKeyDown}>
      <div className="kd-preview-bar">
        <span className="kd-preview-lang">{alt}</span>
        <RadioGroup
          // Send feedback's tool row, as it sits in its bar.
          className="kd-segmented kd-feedback-tools"
          aria-label="Drawing tool"
          value={tool}
          onValueChange={(v) => setTool(TOOLS.find((t) => t.tool === v)?.tool ?? "pen")}
        >
          {TOOLS.map((t) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
            <label key={t.tool} className="kd-segment">
              <Radio value={t.tool} className="kd-sr-only" />
              {t.label}
              <Kbd keys={t.key} />
            </label>
          ))}
        </RadioGroup>
        <Button variant="quiet" kbd={modKey(mac, "Z")} disabled={marks.length === 0} onClick={undo}>
          Undo
        </Button>
        <Button variant="secondary" kbd="Esc" onClick={() => close(null)}>
          Cancel
        </Button>
        <Button variant="primary" kbd={modKey(mac, "↵")} onClick={done}>
          Done
        </Button>
      </div>
      {error && (
        <p className="kd-sheet-note kd-sheet-error" role="alert">
          {error}
        </p>
      )}
      <div className="kd-image-draw" {...handlers}>
        <img
          ref={image}
          className="kd-image-viewer-img"
          src={src}
          alt={alt}
          draggable={false}
          onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        />
        {size && image.current && <Ink size={size} k={scale(image.current)} marks={drag ? [...marks, drag] : marks} />}
      </div>
    </div>
  );
}

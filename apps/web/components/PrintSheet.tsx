"use client";

import "./print-sheet.css";
import { Card, SHAPES, type CardPhoto, type Shape, type Variation } from "@one-of-one/card";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/Icon";
import { Strip } from "@/components/Strip";
import { type PrintVia, canSharePrints } from "@/lib/print";

export interface PrintChoice {
  shape: Shape;
  border: boolean;
  via: PrintVia;
}

export interface PrintSheetProps {
  photo: CardPhoto;
  caption: { place: string; date: string; coords: string };
  /** The card's design; null prints the plain mat whatever Border says. */
  variation: Variation | null;
  wall: "light" | "dark";
  onPrint: (choice: PrintChoice) => void;
  onClose: () => void;
}

/**
 * Print: the card in the chosen shape, with or without its border, then Share and Download. Every opening starts
 * at Gallery with the border. A print has no intro and no motion, so the preview has neither.
 */
export function PrintSheet({ photo, caption, variation, wall, onPrint, onClose }: PrintSheetProps) {
  const [shape, setShape] = useState<Shape>("gallery");
  const [border, setBorder] = useState(true);
  // The sheet only ever mounts after a tap, so never on the server.
  const [canShare] = useState(canSharePrints);
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Modal: the screen behind goes inert, and focus goes back to where it was when the sheet closes.
    const app = document.querySelector<HTMLElement>(".app");
    const opener = document.activeElement as HTMLElement | null;
    app?.setAttribute("inert", "");
    cancel.current?.focus();
    return () => {
      app?.removeAttribute("inert");
      if (opener?.isConnected && typeof opener.focus === "function") opener.focus();
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const preview = border && variation ? { ...variation, motion: "none" as const } : null;

  return createPortal(
    <div className="print-sheet" role="dialog" aria-modal="true" aria-label="Print">
      <div className="print-sheet-column">
        <div className="print-sheet-bar">
          <button ref={cancel} type="button" className="icon-target" aria-label="Cancel" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="card-area">
          <Card
            photo={photo}
            place={caption.place}
            date={caption.date}
            coords={caption.coords}
            number={null}
            wall={wall}
            variation={preview}
            shape={shape}
          />
        </div>
        <div className="print-field">
          <span className="label">Shape</span>
          <Strip
            size="option"
            cells={Object.values(SHAPES).map((s) => ({
              label: s.label,
              text: s.label,
              selected: shape === s.id,
              onClick: () => setShape(s.id),
            }))}
          />
        </div>
        <div className="print-field">
          <span className="label">Border</span>
          <Strip
            size="option"
            cells={[
              {
                label: "Plain",
                text: "Plain",
                selected: !border,
                onClick: () => setBorder(false),
              },
              {
                label: "Border",
                text: "Border",
                selected: border,
                onClick: () => setBorder(true),
              },
            ]}
          />
        </div>
        <div className="actions">
          <Strip
            cells={[
              ...(canShare
                ? [{ label: "Share print", icon: "share" as const, onClick: () => onPrint({ shape, border, via: "share" }) }]
                : []),
              { label: "Download print", icon: "download", selected: true, onClick: () => onPrint({ shape, border, via: "download" }) },
            ]}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}

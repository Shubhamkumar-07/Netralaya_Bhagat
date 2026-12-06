import { PDFDocument, PageSizes, StandardFonts, rgb } from "pdf-lib";
import "regenerator-runtime/runtime.js";
import fontkit from "@pdf-lib/fontkit";
import latin from "@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-latin-400-normal.woff";
import latinExtended from "@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-latin-ext-400-normal.woff";
import devanagari from "@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff";

const widths = [90, 95, 69, 30, 48, 58, 69, 57, 66, 43, 42, 45, 72];
const tableWidth = widths.reduce((total, width) => total + width, 0);
const [pageHeight, pageWidth] = PageSizes.A4;
const margin = (pageWidth - tableWidth) / 2;
const fontSize = 9;
const lineHeight = 14;
const padding = 5;
const ink = rgb(0.07, 0.15, 0.23);
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function wrap(value, width, fonts) {
  const lines = [[]];
  let remaining = width;
  const text = String(value ?? "").replace(/\s+/gu, " ").trim();
  for (const word of text.split(/( )/u).filter(Boolean)) {
    const runs = [];
    for (const { segment } of segmenter.segment(word)) {
      const font = fonts.find(item => Array.from(segment).every(char => item.codes.has(char.codePointAt(0))));
      const previous = runs.at(-1);
      const selected = font ?? fonts[0];
      const glyphs = font ? segment : "?";
      if (previous?.font === selected.font) previous.text += glyphs;
      else runs.push({ font: selected.font, text: glyphs });
    }
    const wordWidth = runs.reduce((total, run) => total + run.font.widthOfTextAtSize(run.text, fontSize), 0);
    if (word === " " && (remaining === width || wordWidth > remaining)) continue;
    if (wordWidth > remaining && remaining < width) {
      lines.push([]);
      remaining = width;
    }
    for (const run of runs) {
      let part = "";
      for (const { segment } of segmenter.segment(run.text)) {
        if ((part || remaining < width) && run.font.widthOfTextAtSize(part + segment, fontSize) > remaining) {
          if (part) lines.at(-1).push({ font: run.font, text: part });
          lines.push([]);
          remaining = width;
          part = "";
        }
        part += segment;
      }
      if (part) {
        lines.at(-1).push({ font: run.font, text: part });
        remaining -= run.font.widthOfTextAtSize(part, fontSize);
      }
    }
  }
  return lines;
}

export async function createAppointmentPdf(headers, records) {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Bhagat Netralaya Appointment Report");
  pdf.registerFontkit(fontkit);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const faces = await Promise.all([latin, latinExtended, devanagari].map(bytes => pdf.embedFont(bytes, { subset: true })));
  const fonts = faces.map(font => ({ font, codes: new Set(font.getCharacterSet()) }));
  const headerFonts = [{ font: bold, codes: new Set(bold.getCharacterSet()) }];
  const columnLabels = headers.map((label, index) => wrap(label, widths[index] - 2 * padding, headerFonts));

  let page;
  let top;
  function drawRow(cells, height, background) {
    page.drawRectangle({ x: margin, y: top - height, width: tableWidth, height, color: background });
    let left = margin;
    cells.forEach((lines, index) => {
      lines.forEach((runs, line) => {
        let x = left + padding;
        for (const { font, text } of runs) {
          page.drawText(text, { x, y: top - padding - fontSize - line * lineHeight, font, size: fontSize, color: ink });
          x += font.widthOfTextAtSize(text, fontSize);
        }
      });
      left += widths[index];
    });
    top -= height;
  }

  function startPage() {
    page = pdf.addPage([pageWidth, pageHeight]);
    page.drawRectangle({ x: 0, y: 0, width: pageWidth, height: pageHeight, color: rgb(1, 1, 1) });
    page.drawText("Appointment report", { x: margin, y: pageHeight - 52, font: bold, size: 23, color: ink });
    page.drawText(`Bhagat Netralaya | ${records.length} appointment ${records.length === 1 ? "request" : "requests"}`, {
      x: margin, y: pageHeight - 73, font: regular, size: 11, color: ink,
    });
    page.drawText(`Page ${pdf.getPageCount()}`, { x: margin, y: 24, font: regular, size: 9, color: ink });
    top = pageHeight - 95;
    drawRow(columnLabels, Math.max(...columnLabels.map(lines => lines.length)) * lineHeight + 2 * padding, rgb(0.87, 0.94, 0.93));
  }

  startPage();
  if (!records.length) page.drawText("No appointment requests yet.", { x: margin + padding, y: top - 24, font: regular, size: 11, color: ink });
  records.forEach((record, index) => {
    const cells = record.map((value, column) => wrap(value, widths[column] - 2 * padding, fonts));
    const height = Math.max(...cells.map(lines => lines.length)) * lineHeight + 2 * padding;
    if (top - height < 42) startPage();
    drawRow(cells, height, index % 2 ? rgb(0.96, 0.98, 0.98) : rgb(1, 1, 1));
  });
  return pdf.save({ useObjectStreams: false });
}

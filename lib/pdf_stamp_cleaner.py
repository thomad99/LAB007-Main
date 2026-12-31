"""
Append the cleaner's signature on a new page so it cannot cover the company signature.
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from pdf_stamp_agent import fitz  # noqa: E402


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--signature", required=True)
    parser.add_argument("--name", required=True)
    parser.add_argument("--date", required=True)
    args = parser.parse_args()

    if not os.path.exists(args.input):
        raise FileNotFoundError("Input PDF not found")
    if not os.path.exists(args.signature):
        raise FileNotFoundError("Signature image not found")

    doc = fitz.open(args.input)
    if doc.page_count == 0:
        raise RuntimeError("Input PDF has no pages")

    ref = doc[-1].rect
    page = doc.new_page(width=ref.width, height=ref.height)
    margin_x = 50
    y = 72
    page.insert_text(
        fitz.Point(margin_x, y),
        "Employee Acceptance and Signature",
        fontsize=12,
        fontname="helv",
        color=(0, 0, 0),
    )
    y += 24
    page.insert_text(
        fitz.Point(margin_x, y),
        "Employee Signature:",
        fontsize=10,
        fontname="helv",
        color=(0, 0, 0),
    )
    y += 16

    sig_pix = fitz.Pixmap(args.signature)
    sw, sh = sig_pix.width, sig_pix.height
    sig_pix = None
    if sw <= 0 or sh <= 0:
        raise RuntimeError("Invalid signature image dimensions")
    max_w = min(220, ref.width - 2 * margin_x)
    ratio = sh / sw
    h = max(40, min(90, max_w * ratio))
    page.insert_image(fitz.Rect(margin_x, y, margin_x + max_w, y + h), filename=args.signature, keep_proportion=True)
    y += h + 16
    page.insert_text(
        fitz.Point(margin_x, y),
        f"Printed Name: {args.name}",
        fontsize=10,
        fontname="helv",
        color=(0, 0, 0),
    )
    y += 18
    page.insert_text(
        fitz.Point(margin_x, y),
        f"Date: {args.date}",
        fontsize=10,
        fontname="helv",
        color=(0, 0, 0),
    )

    if os.path.exists(args.output):
        os.remove(args.output)
    doc.save(args.output, garbage=4, deflate=True)
    doc.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)

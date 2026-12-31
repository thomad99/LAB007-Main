"""
Build a prepared cleaner agreement from the master PDF.

Drops a trailing company-signature page from the template, then appends an
electronic execution record that names the cleaner and the start date.
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from pdf_stamp_agent import fitz  # noqa: E402  (ensures PyMuPDF is available)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--cleaner", required=True)
    parser.add_argument("--start", required=True)
    args = parser.parse_args()

    cleaner = " ".join(str(args.cleaner or "").split())
    start = str(args.start or "").strip()
    if not cleaner:
        raise RuntimeError("Cleaner name is required")
    if not start:
        raise RuntimeError("Start date is required")
    if not os.path.exists(args.input):
        raise FileNotFoundError("Agreement template PDF not found")

    doc = fitz.open(args.input)
    if doc.page_count == 0:
        raise RuntimeError("Agreement template PDF has no pages")

    while doc.page_count > 1:
        last_text = doc[-1].get_text("text") or ""
        if "Representing:" in last_text and "Agent Signature:" in last_text:
            doc.delete_page(doc.page_count - 1)
            continue
        break

    ref = doc[-1].rect
    page = doc.new_page(width=ref.width, height=ref.height)
    margin_x = 54
    y = 72
    page.insert_text(
        fitz.Point(margin_x, y),
        "Electronic execution record",
        fontsize=16,
        fontname="helv",
        color=(0, 0, 0),
    )
    y += 28
    page.insert_text(
        fitz.Point(margin_x, y),
        "This record identifies the Cleaner and the effective date named in the agreement.",
        fontsize=10,
        fontname="helv",
        color=(0, 0, 0),
    )
    y += 32
    lines = [
        "Company: My Smart Life LLC, doing business as Elite Cleaning Services",
        f"Cleaner: {cleaner}",
        f"Start date: {start}",
        "The agreement takes effect on this start date.",
    ]
    for line in lines:
        page.insert_text(
            fitz.Point(margin_x, y),
            line,
            fontsize=12,
            fontname="helv",
            color=(0, 0, 0),
        )
        y += 22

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

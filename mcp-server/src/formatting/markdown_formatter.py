"""
Markdown formatting utilities for A-Share MCP Server.
"""
import logging

import pandas as pd

logger = logging.getLogger(__name__)

# Common number of trading days per year. Max rows to display in Markdown output.
MAX_MARKDOWN_ROWS = 250


def format_df_to_markdown(df: pd.DataFrame, max_rows: int = None) -> str:
    """Formats a Pandas DataFrame to a Markdown string with row truncation."""
    if df.empty:
        logger.warning("Attempted to format an empty DataFrame to Markdown.")
        return "(No data available to display)"

    if max_rows is None:
        max_rows = MAX_MARKDOWN_ROWS
        logger.debug(f"max_rows defaulted to MAX_MARKDOWN_ROWS: {max_rows}")

    original_rows = df.shape[0]
    rows_to_show = min(original_rows, max_rows)
    df_display = df.head(rows_to_show)

    try:
        markdown_table = df_display.to_markdown(index=False)
    except Exception as e:
        logger.error(f"Error converting DataFrame to Markdown: {e}", exc_info=True)
        return "Error: Could not format data into Markdown table."

    if original_rows > rows_to_show:
        note = f"rows truncated to the limit of {rows_to_show} (from {original_rows})"
        logger.debug(f"Markdown table generated with truncation notes: {note}")
        return f"Note: Data truncated ({note}).\n\n{markdown_table}"
    logger.debug("Markdown table generated without truncation.")
    return markdown_table

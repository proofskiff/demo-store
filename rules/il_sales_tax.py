"""Illinois sales tax for the demo store (job 4346 Code Review fixture)."""

IL_RATE_BASIS_POINTS = 625  # 6.25%


def il_sales_tax_cents(subtotal_cents: int) -> int:
    """Sales tax at 6.25% of the subtotal, rounded down to whole cents."""
    return subtotal_cents * IL_RATE_BASIS_POINTS // 1000

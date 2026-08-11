# UT Dallas dining source boundaries

LifeOS treats UT Dallas Auxiliary Services and Dine On Campus as independent public dining sources.

- Auxiliary Services is used for the university-published open-now table and UTD-specific Boost / delivery-robot annotations.
- Dine On Campus is used for live location status and per-location menu data through its public JSON endpoints.
- A failure from either source must not make the whole Dining surface unavailable when the other source still returns usable data.
- Dining data is informational only. It never creates LifeOS events or scheduler commitments.

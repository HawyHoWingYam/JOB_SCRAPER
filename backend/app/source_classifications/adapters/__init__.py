from app.source_classifications.adapters.base import SourceClassificationAdapter
from app.source_classifications.adapters.ctgoodjobs import (
    CTgoodjobsSourceClassificationAdapter,
)
from app.source_classifications.adapters.jobsdb import (
    JobStreetSGSourceClassificationAdapter,
    JobsDBSourceClassificationAdapter,
    SeekSourceClassificationAdapter,
)
from app.source_classifications.adapters.offertoday import (
    OfferTodaySourceClassificationAdapter,
)

__all__ = [
    "CTgoodjobsSourceClassificationAdapter",
    "JobStreetSGSourceClassificationAdapter",
    "JobsDBSourceClassificationAdapter",
    "OfferTodaySourceClassificationAdapter",
    "SeekSourceClassificationAdapter",
    "SourceClassificationAdapter",
]

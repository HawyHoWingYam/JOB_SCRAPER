from app.source_classifications.adapters.base import SourceClassificationAdapter
from app.source_classifications.adapters.ctgoodjobs import (
    CTgoodjobsSourceClassificationAdapter,
)
from app.source_classifications.adapters.generic import (
    GenericSourceClassificationAdapter,
)
from app.source_classifications.adapters.jobsdb import (
    JobStreetSGSourceClassificationAdapter,
    JobsDBSourceClassificationAdapter,
    SeekSourceClassificationAdapter,
)
from app.source_classifications.adapters.linkedin import (
    LinkedInSourceClassificationAdapter,
)
from app.source_classifications.adapters.offertoday import (
    OfferTodaySourceClassificationAdapter,
)

__all__ = [
    "CTgoodjobsSourceClassificationAdapter",
    "GenericSourceClassificationAdapter",
    "JobStreetSGSourceClassificationAdapter",
    "JobsDBSourceClassificationAdapter",
    "LinkedInSourceClassificationAdapter",
    "OfferTodaySourceClassificationAdapter",
    "SeekSourceClassificationAdapter",
    "SourceClassificationAdapter",
]

"""Hong Kong Job Board connectors (Slice B / Issue #351)."""

from app.sources.connectors.boards.cpjobs import CPJobsConnector
from app.sources.connectors.boards.efinancialcareers import EFinancialCareersConnector
from app.sources.connectors.boards.glassdoor_hk import GlassdoorHKConnector
from app.sources.connectors.boards.indeed_hk import IndeedHKConnector
from app.sources.connectors.boards.jobmarket_hk import JobMarketHKConnector
from app.sources.connectors.boards.jump_mingpao import JumpMingPaoConnector
from app.sources.connectors.boards.moovup import MoovupConnector
from app.sources.connectors.boards.recruit_hk import RecruitHKConnector
from app.sources.connectors.boards.wantedly import WantedlyHKConnector
from app.sources.connectors.boards.wellfound import WellfoundHKConnector

__all__ = [
    "CPJobsConnector",
    "EFinancialCareersConnector",
    "GlassdoorHKConnector",
    "IndeedHKConnector",
    "JobMarketHKConnector",
    "JumpMingPaoConnector",
    "MoovupConnector",
    "RecruitHKConnector",
    "WantedlyHKConnector",
    "WellfoundHKConnector",
]

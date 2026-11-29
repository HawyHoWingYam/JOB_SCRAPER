"""Curated two-level bilingual Company Industry Taxonomy for HK/SG Canonical Employers (ADR-0012).

Replaces the retired 5-level HSIC V2.0 census file (``hsic_v2.json``) with 18 Level-1
modern job-market business sectors and 70 Level-2 sub-sectors in English and
Traditional Chinese (``zh_hk``).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from sqlalchemy import Connection, select
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.orm import Session

RECRUITMENT_STAFFING_L1_CODE = "recruitment_staffing"


@dataclass(frozen=True, slots=True)
class CompanyIndustrySeed:
    code: str
    parent_code: str | None
    level: int
    name_en: str
    name_zh_hk: str
    sort_order: int

    def to_row(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "parent_code": self.parent_code,
            "level": self.level,
            "name_en": self.name_en,
            "name_zh_hk": self.name_zh_hk,
            "sort_order": self.sort_order,
        }


_TAXONOMY_DEFINITION: tuple[
    tuple[str, str, str, tuple[tuple[str, str, str], ...]],
    ...,
] = (
    (
        "technology_software",
        "Technology & Software",
        "科技與軟件",
        (
            ("tech_enterprise_saas", "Enterprise Software & SaaS", "企業軟件與 SaaS"),
            ("tech_consumer_internet", "Consumer Internet & Platforms", "消費互聯網與平台"),
            ("tech_cybersecurity", "Cybersecurity & Information Security", "網絡安全與資訊保安"),
            ("tech_it_services", "IT Services & System Integration", "資訊科技服務與系統整合"),
            ("tech_developer_tools", "Developer Tools & Infrastructure", "開發者工具與基礎設施"),
        ),
    ),
    (
        "ai_data_cloud",
        "AI, Data & Cloud",
        "人工智能、數據與雲端",
        (
            ("ai_generative_ml", "Artificial Intelligence & Machine Learning", "人工智能與機器學習"),
            ("ai_data_analytics", "Data Platforms & Analytics", "數據平台與分析"),
            ("ai_cloud_infrastructure", "Cloud Computing & Data Centres", "雲端運算與數據中心"),
            ("ai_robotics_automation", "Robotics & Autonomous Systems", "機械人與自動化系統"),
        ),
    ),
    (
        "fintech_financial_services",
        "FinTech & Financial Services",
        "金融科技與金融服務",
        (
            ("fintech_payments", "Digital Payments & Wallets", "電子支付與錢包"),
            ("fintech_wealth_insurtech", "WealthTech & InsurTech", "財富科技與保險科技"),
            ("fintech_digital_assets", "Digital Assets & Web3", "數碼資產與 Web3"),
            ("fintech_insurance", "Insurance & Reinsurance", "保險與再保險"),
            ("fintech_lending_credit", "Consumer Finance & Credit", "消費金融與信貸"),
        ),
    ),
    (
        "banking_capital_markets",
        "Banking & Capital Markets",
        "銀行與資本市場",
        (
            ("banking_retail_commercial", "Retail & Commercial Banking", "零售及商業銀行"),
            ("banking_investment_ib", "Investment Banking & Advisory", "投資銀行與顧問"),
            ("banking_asset_management", "Asset & Wealth Management", "資產及財富管理"),
            ("banking_hedge_pe_vc", "Hedge Funds, Private Equity & VC", "對沖基金、私募及創投"),
            ("banking_exchanges_trading", "Exchanges, Brokerage & Proprietary Trading", "交易所、券商與自營交易"),
        ),
    ),
    (
        "ecommerce_retail_tech",
        "E-Commerce & Retail Tech",
        "電子商貿與零售科技",
        (
            ("ecom_marketplaces", "E-Commerce Marketplaces", "電商平台"),
            ("ecom_omnichannel_retail", "Omnichannel & Luxury Retail", "全渠道及奢侈品零售"),
            ("ecom_fmcg_consumer", "FMCG & Consumer Brands", "快速消費品與消費品牌"),
            ("ecom_retail_tech", "Retail Tech & Point-of-Sale", "零售科技與銷售系統"),
        ),
    ),
    (
        "telecommunications",
        "Telecommunications",
        "電訊與通訊",
        (
            ("telecom_carriers", "Telecom Operators & ISPs", "電訊營運商與網絡服務"),
            ("telecom_network_equipment", "Networking & Telecom Equipment", "網絡及通訊設備"),
            ("telecom_satcom_iot", "IoT & Connectivity Solutions", "物聯網與連接方案"),
        ),
    ),
    (
        "consulting_professional_services",
        "Consulting & Professional Services",
        "顧問與專業服務",
        (
            ("prof_management_consulting", "Management & Strategy Consulting", "管理與策略顧問"),
            ("prof_accounting_audit", "Accounting, Audit & Tax", "會計、審計與稅務"),
            ("prof_legal_compliance", "Legal, Risk & Compliance", "法律、風險與合規"),
            ("prof_marketing_pr", "Marketing, PR & Creative Agencies", "市場推廣、公關及創意代理"),
            ("prof_engineering_design", "Architecture, Engineering & Design", "建築、工程與設計顧問"),
        ),
    ),
    (
        RECRUITMENT_STAFFING_L1_CODE,
        "Recruitment & Staffing",
        "招聘與人力資源顧問",
        (
            ("recruit_executive_search", "Executive Search & Headhunting", "高管獵頭與人才搜尋"),
            ("recruit_contingency_agency", "Specialist Recruitment Agencies", "專業招聘顧問"),
            ("recruit_staffing_outsourcing", "Contract Staffing & Outsourcing", "合約外判與派遣服務"),
            ("recruit_hr_tech", "HR Tech & Talent Platforms", "人力資源科技與招聘平台"),
        ),
    ),
    (
        "healthcare_biotech",
        "Healthcare & BioTech",
        "醫療保健與生物科技",
        (
            ("health_hospitals_clinics", "Hospitals, Clinics & Medical Services", "醫院、診所及醫療服務"),
            ("health_pharma_biotech", "Pharmaceuticals & Biotechnology", "製藥與生物科技"),
            ("health_medtech_diagnostics", "MedTech, Devices & Diagnostics", "醫療科技、器械與診斷"),
            ("health_digital_health", "Digital Health & HealthTech", "數碼醫療與健康科技"),
        ),
    ),
    (
        "property_real_estate",
        "Property & Real Estate",
        "地產與物業",
        (
            ("prop_developers", "Property Developers & REITs", "地產發展商與房託基金"),
            ("prop_agency_management", "Property Agency & Facilities Management", "地產代理與物業設施管理"),
            ("prop_construction_infra", "Construction & Civil Infrastructure", "建築與土木基建"),
            ("prop_proptech", "PropTech & Smart Buildings", "地產科技與智能建築"),
        ),
    ),
    (
        "logistics_supply_chain",
        "Logistics & Supply Chain",
        "物流與供應鏈",
        (
            ("logi_freight_shipping", "Maritime, Aviation & Freight Forwarding", "航運、航空及貨運代理"),
            ("logi_express_fulfillment", "Express Delivery & Warehouse Fulfillment", "速遞配送與倉儲履約"),
            ("logi_supply_chain_tech", "Supply Chain & Trade Tech", "供應鏈與貿易科技"),
            ("logi_public_transport", "Public Transit & Mobility", "公共交通與出行服務"),
        ),
    ),
    (
        "manufacturing_hardware",
        "Manufacturing & Hardware",
        "製造業與硬件",
        (
            ("mfg_semiconductors", "Semiconductors & Electronics", "半導體與電子元件"),
            ("mfg_consumer_hardware", "Consumer Electronics & Smart Devices", "消費電子與智能硬件"),
            ("mfg_industrial_precision", "Industrial & Precision Manufacturing", "工業與精密製造"),
            ("mfg_apparel_sourcing", "Apparel, Textiles & Global Sourcing", "服裝、紡織與全球採購"),
        ),
    ),
    (
        "media_gaming_entertainment",
        "Media, Gaming & Entertainment",
        "媒體、遊戲與娛樂",
        (
            ("media_gaming_esports", "Video Games & Interactive Entertainment", "電子遊戲與互動娛樂"),
            ("media_streaming_broadcast", "Digital Media, Streaming & Broadcasting", "數碼媒體、串流與廣播"),
            ("media_publishing_events", "Publishing, Sports & Live Events", "出版、體育及大型活動"),
            ("media_adtech", "AdTech & Media Monetization", "廣告科技與媒體變現"),
        ),
    ),
    (
        "hospitality_travel",
        "Hospitality & Travel",
        "酒店、餐飲與旅遊",
        (
            ("hosp_hotels_resorts", "Hotels, Resorts & Integrated Entertainment", "酒店、度假村及綜合娛樂"),
            ("hosp_fnb_catering", "Food & Beverage Chains", "餐飲集團與食品服務"),
            ("hosp_travel_aviation", "TravelTech, Airlines & Tourism", "旅遊科技、航空與觀光"),
        ),
    ),
    (
        "education_edtech",
        "Education & EdTech",
        "教育與教育科技",
        (
            ("edu_higher_research", "Universities & Research Institutes", "高等院校與研究機構"),
            ("edu_k12_schools", "International & K-12 Schools", "國際及中小學教育"),
            ("edu_edtech_training", "EdTech & Professional Training", "教育科技與專業培訓"),
        ),
    ),
    (
        "energy_sustainability",
        "Energy & Sustainability",
        "能源與可持續發展",
        (
            ("energy_utilities_power", "Utilities, Power & Gas", "公用事業、電力與燃氣"),
            ("energy_renewables_cleantech", "CleanTech, Renewables & ESG", "潔淨科技、再生能源與 ESG"),
            ("energy_commodities_oil", "Energy Trading & Commodities", "能源貿易與大宗商品"),
        ),
    ),
    (
        "public_sector_ngo",
        "Public Sector & NGO",
        "公營機構與非牟利組織",
        (
            ("public_government_statutory", "Government & Statutory Bodies", "政府部門與法定機構"),
            ("public_regulators_associations", "Regulators & Industry Associations", "監管機構與行業協會"),
            ("public_ngo_social", "NGOs, Charities & Social Enterprises", "非政府組織、慈善及社企"),
        ),
    ),
    (
        "conglomerates_other",
        "Conglomerates & Other",
        "綜合企業與其他",
        (
            ("other_diversified_conglomerates", "Diversified Conglomerates & Holdings", "多元化綜合企業與控股集團"),
            ("other_trading_import_export", "General Trading & Import/Export", "一般貿易與進出口"),
            ("other_unclassified", "Other Business Services", "其他商業服務"),
        ),
    ),
)


def _build_seeds() -> tuple[CompanyIndustrySeed, ...]:
    l1_seeds: list[CompanyIndustrySeed] = []
    l2_seeds: list[CompanyIndustrySeed] = []
    for l1_index, (l1_code, l1_en, l1_zh, children) in enumerate(
        _TAXONOMY_DEFINITION, start=1
    ):
        l1_sort = l1_index * 100
        l1_seeds.append(
            CompanyIndustrySeed(
                code=l1_code,
                parent_code=None,
                level=1,
                name_en=l1_en,
                name_zh_hk=l1_zh,
                sort_order=l1_sort,
            )
        )
        for l2_index, (l2_code, l2_en, l2_zh) in enumerate(children, start=1):
            l2_seeds.append(
                CompanyIndustrySeed(
                    code=l2_code,
                    parent_code=l1_code,
                    level=2,
                    name_en=l2_en,
                    name_zh_hk=l2_zh,
                    sort_order=l1_sort + l2_index,
                )
            )
    # Emit all L1 rows before L2 rows so FK parent_code -> code inserts cleanly.
    return tuple(l1_seeds + l2_seeds)


COMPANY_INDUSTRY_SEEDS: tuple[CompanyIndustrySeed, ...] = _build_seeds()
COMPANY_INDUSTRY_BY_CODE: dict[str, CompanyIndustrySeed] = {
    seed.code: seed for seed in COMPANY_INDUSTRY_SEEDS
}
COMPANY_INDUSTRY_CHILDREN_BY_PARENT: dict[str, tuple[CompanyIndustrySeed, ...]] = {
    l1.code: tuple(
        seed for seed in COMPANY_INDUSTRY_SEEDS if seed.parent_code == l1.code
    )
    for l1 in COMPANY_INDUSTRY_SEEDS
    if l1.level == 1
}


def is_valid_industry_code(code: str | None) -> bool:
    normalized = str(code or "").strip()
    return bool(normalized and normalized in COMPANY_INDUSTRY_BY_CODE)


def get_industry_seed(code: str | None) -> CompanyIndustrySeed | None:
    normalized = str(code or "").strip()
    if not normalized:
        return None
    return COMPANY_INDUSTRY_BY_CODE.get(normalized)


def get_industry_code_with_descendants(code: str | None) -> tuple[str, ...]:
    """Return ``(code,)`` for L2 codes, or ``(l1_code, *l2_child_codes)`` for L1 codes."""
    normalized = str(code or "").strip()
    if not normalized:
        return ()
    children = COMPANY_INDUSTRY_CHILDREN_BY_PARENT.get(normalized, ())
    if children:
        return (normalized, *(child.code for child in children))
    return (normalized,)


def is_recruitment_staffing_code(code: str | None) -> bool:
    seed = get_industry_seed(code)
    if seed is None:
        return False
    return (
        seed.code == RECRUITMENT_STAFFING_L1_CODE
        or seed.parent_code == RECRUITMENT_STAFFING_L1_CODE
    )


def get_industry_tree(db: Session | None = None) -> list[dict[str, Any]]:
    """Return the full 2-level bilingual Company Industry tree sorted by ``sort_order``."""
    rows: list[dict[str, Any]] = []
    if db is not None:
        from app.models.canonical_employer import CompanyIndustry

        connection = db.connection()
        if sa_inspect(connection).has_table(CompanyIndustry.__tablename__):
            db_rows = (
                db.query(CompanyIndustry)
                .order_by(CompanyIndustry.level.asc(), CompanyIndustry.sort_order.asc())
                .all()
            )
            if db_rows:
                rows = [
                    {
                        "code": row.code,
                        "parent_code": row.parent_code,
                        "level": row.level,
                        "name_en": row.name_en,
                        "name_zh_hk": row.name_zh_hk,
                        "sort_order": row.sort_order,
                    }
                    for row in db_rows
                ]

    if not rows:
        rows = [seed.to_row() for seed in COMPANY_INDUSTRY_SEEDS]

    nodes_by_code: dict[str, dict[str, Any]] = {}
    roots: list[dict[str, Any]] = []
    for row in rows:
        node = {**row, "children": []}
        nodes_by_code[row["code"]] = node
        if row["level"] == 1 or row["parent_code"] is None:
            roots.append(node)

    for row in rows:
        parent_code = row["parent_code"]
        if parent_code and parent_code in nodes_by_code:
            nodes_by_code[parent_code]["children"].append(nodes_by_code[row["code"]])

    roots.sort(key=lambda item: (item["sort_order"], item["code"]))
    for root in roots:
        root["children"].sort(key=lambda item: (item["sort_order"], item["code"]))
    return roots


def reconcile_company_industry_taxonomy(connection: Connection | Session) -> dict[str, int]:
    """Idempotently seed/update all 2-level Company Industry rows without committing."""
    from app.models.canonical_employer import CompanyIndustry

    table = CompanyIndustry.__table__
    existing = {
        row["code"]: dict(row)
        for row in connection.execute(
            select(
                table.c.code,
                table.c.parent_code,
                table.c.level,
                table.c.name_en,
                table.c.name_zh_hk,
                table.c.sort_order,
            )
        ).mappings()
    }

    inserted = 0
    updated = 0
    # L1 first, then L2, preserving parent FK integrity.
    for seed in COMPANY_INDUSTRY_SEEDS:
        expected = seed.to_row()
        current = existing.get(seed.code)
        if current is None:
            connection.execute(table.insert().values(**expected))
            inserted += 1
        elif any(
            current[field] != expected[field]
            for field in ("parent_code", "level", "name_en", "name_zh_hk", "sort_order")
        ):
            connection.execute(
                table.update()
                .where(table.c.code == seed.code)
                .values(
                    parent_code=expected["parent_code"],
                    level=expected["level"],
                    name_en=expected["name_en"],
                    name_zh_hk=expected["name_zh_hk"],
                    sort_order=expected["sort_order"],
                )
            )
            updated += 1

    return {
        "inserted": inserted,
        "updated": updated,
        "total": len(COMPANY_INDUSTRY_SEEDS),
    }


__all__ = [
    "COMPANY_INDUSTRY_BY_CODE",
    "COMPANY_INDUSTRY_CHILDREN_BY_PARENT",
    "COMPANY_INDUSTRY_SEEDS",
    "RECRUITMENT_STAFFING_L1_CODE",
    "CompanyIndustrySeed",
    "get_industry_code_with_descendants",
    "get_industry_seed",
    "get_industry_tree",
    "is_recruitment_staffing_code",
    "is_valid_industry_code",
    "reconcile_company_industry_taxonomy",
]

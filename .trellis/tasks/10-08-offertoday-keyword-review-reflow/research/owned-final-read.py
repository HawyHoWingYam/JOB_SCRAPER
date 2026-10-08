from app.config import settings
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
import json
url=make_url(settings.database_url).set(database='keyword_review_browser_test')
assert url.database=='keyword_review_browser_test' and url.database.endswith('_test')
engine=create_engine(url,isolation_level='REPEATABLE READ')
with engine.connect() as connection:
    with connection.begin():
        connection.execute(text('SET TRANSACTION READ ONLY'))
        assert connection.execute(text('SELECT current_database()')).scalar_one()=='keyword_review_browser_test'
        tables=connection.execute(text("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).scalars().all()
        assert len(tables)==5
        rows=connection.execute(text('SELECT keyword,normalized_keyword,enabled,notes,last_new_job_ids,last_duplicate_rate,last_run_at FROM offertoday_keyword_entries ORDER BY normalized_keyword')).mappings().all()
        logs=connection.execute(text('SELECT added_count,updated_count,disabled_count FROM offertoday_keyword_mutation_logs')).mappings().all()
        reviews=connection.execute(text('SELECT consumed_at IS NOT NULL AS consumed FROM offertoday_keyword_csv_reviews ORDER BY created_at')).mappings().all()
        assert len(rows)==5 and [dict(row) for row in logs]==[{'added_count':1,'updated_count':1,'disabled_count':1}]
        assert [row['consumed'] for row in reviews]==[False,True]
        assert next(row for row in rows if row['normalized_keyword']=='rust')['notes']=='Omitted Rust notes'
        for name in ('python','sql'):
            row=next(row for row in rows if row['normalized_keyword']==name)
            assert (row['last_new_job_ids'],row['last_duplicate_rate'])==(7,0.25)
        result={'database':url.database,'tables':tables,'rows':[dict(row) for row in rows],'logs':[dict(row) for row in logs],'reviews':[dict(row) for row in reviews]}
engine.dispose()
print(json.dumps(result,default=str,ensure_ascii=False))

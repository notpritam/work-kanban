use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, SqlitePool};
use ts_rs::TS;
use uuid::Uuid;

#[derive(Debug, Clone, FromRow, Serialize, Deserialize, TS)]
pub struct Project {
    pub id: Uuid,
    pub name: String,
    pub default_agent_working_dir: Option<String>,
    pub remote_project_id: Option<Uuid>,
    #[ts(type = "Date")]
    pub created_at: DateTime<Utc>,
    #[ts(type = "Date")]
    pub updated_at: DateTime<Utc>,
}

impl Project {
    pub async fn find_all(pool: &SqlitePool) -> Result<Vec<Self>, sqlx::Error> {
        sqlx::query_as!(
            Project,
            r#"SELECT id as "id!: Uuid",
                      name,
                      default_agent_working_dir,
                      remote_project_id as "remote_project_id: Uuid",
                      created_at as "created_at!: DateTime<Utc>",
                      updated_at as "updated_at!: DateTime<Utc>"
               FROM projects
               ORDER BY created_at DESC"#
        )
        .fetch_all(pool)
        .await
    }

    /// Return the local "Local" project, creating it on first use.
    ///
    /// The local Dev 10x board groups tasks under a single implicit project so
    /// that tasks (which require a `project_id`) can be created without the
    /// user first registering a git repository. Uses runtime queries so it
    /// does not depend on the SQLx offline cache.
    pub async fn find_or_create_local(pool: &SqlitePool) -> Result<Self, sqlx::Error> {
        const LOCAL_PROJECT_NAME: &str = "Local";

        if let Some(existing) = sqlx::query_as::<_, Project>(
            r#"SELECT id, name, default_agent_working_dir, remote_project_id, created_at, updated_at
               FROM projects
               WHERE name = ?
               ORDER BY created_at ASC
               LIMIT 1"#,
        )
        .bind(LOCAL_PROJECT_NAME)
        .fetch_optional(pool)
        .await?
        {
            return Ok(existing);
        }

        let id = Uuid::new_v4();
        sqlx::query(r#"INSERT INTO projects (id, name) VALUES (?, ?)"#)
            .bind(id)
            .bind(LOCAL_PROJECT_NAME)
            .execute(pool)
            .await?;

        sqlx::query_as::<_, Project>(
            r#"SELECT id, name, default_agent_working_dir, remote_project_id, created_at, updated_at
               FROM projects
               WHERE id = ?"#,
        )
        .bind(id)
        .fetch_one(pool)
        .await
    }

    pub async fn set_remote_project_id(
        pool: &SqlitePool,
        id: Uuid,
        remote_project_id: Option<Uuid>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query!(
            r#"UPDATE projects
               SET remote_project_id = $2
               WHERE id = $1"#,
            id,
            remote_project_id
        )
        .execute(pool)
        .await?;

        Ok(())
    }
}

use axum::{
    Json, Router,
    extract::{Path, State},
    response::Json as ResponseJson,
    routing::{get, post},
};
use db::models::{
    pipeline::{
        PipelineError, TaskPipelineState, TransitionResult, approve_gate, assign_flow,
        attempt_transition,
    },
    task::Task,
};
use deployment::Deployment;
use serde::Deserialize;
use ts_rs::TS;
use utils::response::ApiResponse;
use uuid::Uuid;

use crate::{DeploymentImpl, error::ApiError};

#[derive(Debug, Deserialize, TS)]
pub struct AssignFlowRequest {
    pub flow_key: String,
    pub version: Option<u32>,
}

async fn assign_task_flow(
    State(deployment): State<DeploymentImpl>,
    Path(task_id): Path<Uuid>,
    Json(payload): Json<AssignFlowRequest>,
) -> Result<ResponseJson<ApiResponse<TaskPipelineState>>, ApiError> {
    ensure_task_exists(&deployment, task_id).await?;
    let template = deployment
        .flow_templates()
        .get(&payload.flow_key, payload.version)
        .ok_or_else(|| ApiError::BadRequest("Flow template not found".to_string()))?;
    let pipeline = assign_flow(task_id, template).map_err(pipeline_error)?;
    pipeline
        .save(&deployment.db().pool)
        .await
        .map_err(pipeline_error)?;
    Ok(ResponseJson(ApiResponse::success(pipeline)))
}

async fn get_pipeline_state(
    State(deployment): State<DeploymentImpl>,
    Path(task_id): Path<Uuid>,
) -> Result<ResponseJson<ApiResponse<TaskPipelineState>>, ApiError> {
    let pipeline = load_pipeline(&deployment, task_id).await?;
    Ok(ResponseJson(ApiResponse::success(pipeline)))
}

async fn transition_pipeline(
    State(deployment): State<DeploymentImpl>,
    Path(task_id): Path<Uuid>,
) -> Result<ResponseJson<ApiResponse<TransitionResult>>, ApiError> {
    let mut pipeline = load_pipeline(&deployment, task_id).await?;
    let result = attempt_transition(&mut pipeline).map_err(pipeline_error)?;
    pipeline
        .save(&deployment.db().pool)
        .await
        .map_err(pipeline_error)?;
    Ok(ResponseJson(ApiResponse::success(result)))
}

async fn approve_pipeline_gate(
    State(deployment): State<DeploymentImpl>,
    Path((task_id, stage_key)): Path<(Uuid, String)>,
) -> Result<ResponseJson<ApiResponse<TaskPipelineState>>, ApiError> {
    let mut pipeline = load_pipeline(&deployment, task_id).await?;
    approve_gate(&mut pipeline, &stage_key).map_err(pipeline_error)?;
    pipeline
        .save(&deployment.db().pool)
        .await
        .map_err(pipeline_error)?;
    Ok(ResponseJson(ApiResponse::success(pipeline)))
}

async fn ensure_task_exists(deployment: &DeploymentImpl, task_id: Uuid) -> Result<(), ApiError> {
    Task::find_by_id(&deployment.db().pool, task_id)
        .await?
        .ok_or_else(|| ApiError::BadRequest("Task not found".to_string()))?;
    Ok(())
}

async fn load_pipeline(
    deployment: &DeploymentImpl,
    task_id: Uuid,
) -> Result<TaskPipelineState, ApiError> {
    TaskPipelineState::find_by_task_id(&deployment.db().pool, task_id)
        .await
        .map_err(pipeline_error)?
        .ok_or_else(|| ApiError::BadRequest("Task pipeline not found".to_string()))
}

fn pipeline_error(error: PipelineError) -> ApiError {
    match error {
        PipelineError::Database(error) => ApiError::Database(error),
        error => ApiError::BadRequest(error.to_string()),
    }
}

pub fn router() -> Router<DeploymentImpl> {
    Router::new()
        .route("/tasks/{task_id}/pipeline", get(get_pipeline_state))
        .route("/tasks/{task_id}/pipeline/assign", post(assign_task_flow))
        .route(
            "/tasks/{task_id}/pipeline/transition",
            post(transition_pipeline),
        )
        .route(
            "/tasks/{task_id}/pipeline/stages/{stage_key}/approve",
            post(approve_pipeline_gate),
        )
}

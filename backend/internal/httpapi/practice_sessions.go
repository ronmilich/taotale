package httpapi

import (
	"errors"
	"net/url"
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/practice"
	"taotale/backend/internal/practice/scheduler"
)

func registerPracticeSessions(r *gin.Engine, store *persistence.Library) {
	group := r.Group("/api/v1/practice/sessions")
	group.GET("/:sessionId/results", func(c *gin.Context) { practiceResults(c, store) })
	group.POST("", func(c *gin.Context) { startPractice(c, store) })
	group.GET("/current", func(c *gin.Context) {
		if !hasLibrary(c, store) {
			return
		}
		row, err := store.CurrentPractice(c.Request.Context())
		if err != nil {
			failLibrary(c, err)
			return
		}
		c.JSON(200, gin.H{"session": practiceSummaryDTO(row)})
	})
	group.GET("/:sessionId", func(c *gin.Context) {
		id, ok := resourceID(c, "sessionId", "SESSION_NOT_FOUND")
		if !ok {
			return
		}
		query, err := url.ParseQuery(c.Request.URL.RawQuery)
		var key pgtype.UUID
		if query.Has("mutationKey") {
			key, ok = parseID(query.Get("mutationKey"))
			ok = ok && len(query["mutationKey"]) == 1
		}
		if err != nil || !ok {
			fail(c, 400, "VALIDATION_ERROR", "Send one UUID mutationKey.")
			return
		}
		if !hasLibrary(c, store) {
			return
		}
		state, outcome, err := store.ReadPractice(c.Request.Context(), id, key)
		if err != nil {
			failPractice(c, err)
			return
		}
		dto := practiceSessionDTO(state)
		if key.Valid {
			dto["reconciliation"] = outcome
		}
		c.JSON(200, dto)
	})
	for path, operation := range map[string]string{
		"reveal": persistence.PracticeReveal, "rate": persistence.PracticeRate, "undo": persistence.PracticeUndo,
		"pause": persistence.PracticePause, "resume": persistence.PracticeResume, "end": persistence.PracticeEnd,
		"takeover": persistence.PracticeTakeover, "close-results": persistence.PracticeCloseResults} {
		group.POST("/:sessionId/"+path, func(c *gin.Context) { changePracticeSession(c, store, operation) })
	}
}

func practiceSummaryDTO(s *queries.GetUnfinishedPracticeRow) gin.H {
	if s == nil {
		return nil
	}
	return gin.H{"sessionId": s.ID, "languageCode": s.LanguageCode, "workflow": s.Workflow, "direction": s.Direction,
		"status": s.Status, "version": s.Version, "controllerEpoch": s.ControllerEpoch,
		"progress": gin.H{"initialSize": s.InitialSize, "ratedInitial": s.RatedInitial, "ratedRetries": s.RatedRetries,
			"pendingRetries": s.PendingRetries, "excludedInitial": s.ExcludedInitial, "excludedRetries": s.ExcludedRetries}}
}

func practiceStateSummary(s persistence.PracticeSessionState) gin.H {
	r, p := s.Record, s.Progress
	return practiceSummaryDTO(&queries.GetUnfinishedPracticeRow{ID: r.ID, LanguageCode: r.LanguageCode, Workflow: r.Workflow,
		Direction: r.Direction, Status: r.Status, Version: r.Version, ControllerEpoch: r.ControllerEpoch, InitialSize: r.InitialSize,
		RatedInitial: p.RatedInitial, RatedRetries: p.RatedRetries, PendingRetries: p.PendingRetries, ExcludedInitial: p.ExcludedInitial, ExcludedRetries: p.ExcludedRetries})
}

func practiceResults(c *gin.Context, store *persistence.Library) {
	id, ok := resourceID(c, "sessionId", "SESSION_NOT_FOUND")
	if !ok {
		return
	}
	query, err := url.ParseQuery(c.Request.URL.RawQuery)
	limit := 5
	if err == nil && query.Has("limit") {
		limit, err = strconv.Atoi(query.Get("limit"))
	}
	if err != nil || limit < 1 || limit > 100 || len(query["limit"]) > 1 || len(query["cursor"]) > 1 || query.Has("cursor") && query.Get("cursor") == "" {
		fail(c, 400, "VALIDATION_ERROR", "Send one page size from 1 to 100 and a valid results cursor.")
		return
	}
	if !hasLibrary(c, store) {
		return
	}
	result, err := store.PracticeResults(c.Request.Context(), id, query.Get("cursor"), limit)
	if err != nil {
		failPractice(c, err)
		return
	}
	recall := result.Recall()
	session := result.Session
	c.JSON(200, gin.H{
		"session": practiceStateSummary(session), "initialRatings": result.Initial,
		"firstSuccesses": recall.FirstSuccess.Count, "firstFailures": recall.FirstFailure.Count,
		"recovered": result.Recovered, "finalSuccesses": recall.FinalSuccess.Count,
		"untestedInitial":    int64(session.Record.InitialSize) - session.Progress.RatedInitial - session.Progress.ExcludedInitial,
		"totalRatedAttempts": result.Attempts, "undoAttemptId": session.Record.UndoAttemptID,
		"difficultTotal": result.DifficultTotal, "difficultCards": result.DifficultCards, "nextCursor": result.NextCursor,
	})
}

func practiceSessionDTO(s persistence.PracticeSessionState) gin.H {
	r := s.Record
	dto := practiceStateSummary(s)
	config := gin.H{"languageCode": r.LanguageCode, "direction": r.Direction, "workflow": r.Workflow, "size": r.RequestedSize}
	if r.Workflow == practice.Custom {
		config["filters"] = s.Filters
	}
	dto["config"], dto["undoAttemptId"] = config, r.UndoAttemptID
	var attempt gin.H
	if r.CurrentAttemptID.Valid {
		card := s.Card
		prompt, answer := card.Word, card.Meaning
		if card.Direction == practice.Recall {
			prompt, answer = answer, prompt
		}
		attempt = gin.H{"attemptId": r.CurrentAttemptID, "kind": r.AttemptKind, "phase": r.Phase, "direction": card.Direction, "prompt": prompt}
		if r.Phase.String == "PROMPT" {
			attempt["onReveal"] = gin.H{"answer": answer, "reading": card.Reading}
		} else {
			attempt["answer"], attempt["reading"] = answer, card.Reading
		}
	}
	dto["currentAttempt"] = attempt
	return dto
}

func startPractice(c *gin.Context, store *persistence.Library) {
	key, ok := generationKey(c)
	if !ok {
		return
	}
	var input struct {
		SessionID string              `json:"sessionId"`
		Config    practiceConfigInput `json:"config"`
	}
	if !DecodeJSON(c, &input) {
		return
	}
	id, validID := parseID(input.SessionID)
	cfg, validConfig := input.Config.config()
	if !validID || !validConfig {
		fail(c, 400, "VALIDATION_ERROR", "Send a session UUID and a valid practice configuration.")
		return
	}
	applyPracticeCommand(c, store, persistence.PracticeCommand{Operation: persistence.PracticeStart, SessionID: id, Key: key, Config: &cfg})
}

func changePracticeSession(c *gin.Context, store *persistence.Library, op string) {
	id, ok := resourceID(c, "sessionId", "SESSION_NOT_FOUND")
	if !ok {
		return
	}
	key, ok := generationKey(c)
	if !ok {
		return
	}
	cmd := persistence.PracticeCommand{SessionID: id, Key: key, Operation: op}
	if op == persistence.PracticeTakeover {
		var input struct {
			Version int64 `json:"expectedVersion"`
			Epoch   int64 `json:"expectedControllerEpoch"`
		}
		if !DecodeJSON(c, &input) {
			return
		}
		cmd.ExpectedVersion, cmd.ExpectedControllerEpoch = input.Version, input.Epoch
		ok = input.Epoch > 0
	} else if op == persistence.PracticeReveal || op == persistence.PracticeRate || op == persistence.PracticeUndo {
		type attemptInput struct {
			Version int64  `json:"expectedVersion"`
			Token   string `json:"controllerToken"`
			Attempt string `json:"attemptId"`
		}
		var input struct {
			attemptInput
			Rating string `json:"rating"`
		}
		if op == persistence.PracticeRate {
			if !DecodeJSON(c, &input) {
				return
			}
		} else if !DecodeJSON(c, &input.attemptInput) {
			return
		}
		cmd.ExpectedVersion, cmd.Rating = input.Version, input.Rating
		attempt, validAttempt := parseID(input.Attempt)
		cmd.AttemptID = attempt
		cmd.ControllerToken, ok = parseID(input.Token)
		ok = ok && validAttempt
	} else {
		var input struct {
			Version int64  `json:"expectedVersion"`
			Token   string `json:"controllerToken"`
		}
		if !DecodeJSON(c, &input) {
			return
		}
		cmd.ExpectedVersion = input.Version
		cmd.ControllerToken, ok = parseID(input.Token)
	}
	if !ok || cmd.ExpectedVersion < 1 {
		fail(c, 400, "VALIDATION_ERROR", "Send the observed version and controller credentials.")
		return
	}
	applyPracticeCommand(c, store, cmd)
}

func applyPracticeCommand(c *gin.Context, store *persistence.Library, cmd persistence.PracticeCommand) {
	if !hasLibrary(c, store) {
		return
	}
	result, err := store.ApplyPractice(c.Request.Context(), cmd)
	if err != nil {
		failPractice(c, err)
		return
	}
	dto := gin.H{"appliedVersion": result.Version, "session": practiceSessionDTO(result.Session)}
	if result.Token.Valid {
		dto["controllerToken"] = result.Token
	}
	c.JSON(200, dto)
}

func failPractice(c *gin.Context, err error) {
	var conflict *persistence.PracticeConflict
	switch {
	case errors.Is(err, practice.ErrNoEligibleCards):
		fail(c, 409, "NO_ELIGIBLE_CARDS", "No cards are eligible for this session.")
	case errors.Is(err, practice.ErrInvalidConfig):
		fail(c, 400, "VALIDATION_ERROR", "Send a valid practice command.")
	case errors.Is(err, scheduler.ErrClockRollback):
		fail(c, 409, "CLOCK_ROLLBACK", "The selection time precedes a recorded review.")
	case errors.Is(err, scheduler.ErrInvalidMemory):
		fail(c, 409, "SCHEDULER_STATE_INVALID", "A practice card has incompatible scheduler state.")
	case errors.As(err, &conflict):
		if conflict.Code == "SESSION_NOT_FOUND" {
			fail(c, 404, conflict.Code, "Practice session not found.")
			return
		}
		var details gin.H
		if conflict.SessionID.Valid {
			details = gin.H{"sessionId": conflict.SessionID, "controllerEpoch": conflict.Epoch, "currentVersion": conflict.Version}
		}
		messages := map[string]string{"SESSION_ALREADY_EXISTS": "Resume or end the unfinished session first.",
			"IDEMPOTENCY_KEY_REUSED": "The key or session ID belongs to another intent.", "CONTROLLER_CONFLICT": "Session control has changed.",
			"VERSION_CONFLICT": "The session has changed.", "INVALID_SESSION_STATE": "This action is unavailable in the current session state.",
			"ATTEMPT_CONFLICT":   "The attempt has changed or was already rated.",
			"REVEAL_REQUIRED":    "Reveal the answer before rating.",
			"UNDO_NOT_AVAILABLE": "This rating can no longer be undone.",
			"VOCABULARY_CHANGED": "Vocabulary changed. Reload the session."}
		failDetails(c, 409, conflict.Code, messages[conflict.Code], details)
	default:
		failLibrary(c, err)
	}
}

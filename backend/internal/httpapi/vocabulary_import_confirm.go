package httpapi

import (
	"bytes"
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/gin-gonic/gin"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/tts"
)

// Only authored validation messages are safe to return to the Import Center.
type confirmationMessage string

func (m confirmationMessage) Error() string { return string(m) }

func confirmVocabularyImport(c *gin.Context, store *persistence.Library) {
	key, ok := generationKey(c)
	if !ok {
		return
	}
	var raw json.RawMessage
	if !DecodeJSON(c, &raw) {
		return
	}
	batch, err := parseImportConfirmation(raw)
	var invalid *importRowError
	if errors.As(err, &invalid) {
		failDetails(c, 400, "VALIDATION_ERROR", invalid.Error(), gin.H{"rowId": invalid.rowID, "issues": invalid.issues})
		return
	}
	if errors.Is(err, persistence.ErrUnsupportedLanguage) {
		failImportValidation(c, unsupportedImportLanguage())
		return
	}
	if errors.Is(err, errImportArraySize) {
		fail(c, 413, "PAYLOAD_TOO_LARGE", err.Error())
		return
	}
	if err != nil {
		message := "Invalid vocabulary import confirmation."
		var validation confirmationMessage
		if errors.As(err, &validation) {
			message = validation.Error()
		}
		fail(c, 400, "VALIDATION_ERROR", message)
		return
	}
	if !hasLibrary(c, store) {
		return
	}
	receipt, err := store.ConfirmVocabularyImport(c.Request.Context(), key, batch)
	if errors.Is(err, persistence.ErrUnsupportedLanguage) {
		failImportValidation(c, unsupportedImportLanguage())
		return
	}
	var conflict *persistence.ImportConflict
	if errors.As(err, &conflict) {
		path := "/entry/word"
		switch conflict.Code {
		case "TOPIC_CONFLICT":
			path = "/topicIds"
		case "METADATA_CHANGED":
			path = "/metadataToken"
		}
		details := gin.H{"issues": []importIssue{{path, conflict.Code, conflict.Message}}}
		if conflict.RowID >= 0 {
			details["rowId"] = conflict.RowID
		}
		failDetails(c, 409, "IMPORT_CONFLICT", conflict.Message, details)
		return
	}
	if err != nil {
		failLibrary(c, err)
		return
	}
	writeImportResult(c, receipt)
}

func retryVocabularyImportSync(c *gin.Context, store *persistence.Library) {
	id, ok := resourceID(c, "importId", "IMPORT_NOT_FOUND")
	if !ok || !hasLibrary(c, store) {
		return
	}
	execution, err := store.RetryVocabularyImportSync(c.Request.Context(), id)
	if errors.Is(err, persistence.ErrImportNotFound) {
		fail(c, 404, "IMPORT_NOT_FOUND", "Import not found.")
		return
	}
	if err != nil {
		failLibrary(c, err)
		return
	}
	writeImportResult(c, execution)
}

func writeImportResult(c *gin.Context, receipt queries.VocabularyImportExecution) {
	sync := gin.H{"state": receipt.SyncState}
	if receipt.SyncAfterItemID.Valid || receipt.SyncProcessedWords.Valid {
		sync["matchingItems"] = receipt.SyncMatchingItems
		sync["createdReferences"] = receipt.SyncCreatedReferences
	}
	if receipt.SyncProcessedWords.Valid {
		sync["processedNewWords"] = receipt.SyncProcessedWords.Int32
	}
	if receipt.SyncErrorCode.Valid {
		sync["errorCode"] = receipt.SyncErrorCode.String
		sync["retryAvailable"] = receipt.SyncErrorCode.String == "SYNC_FAILED" && receipt.SyncFailedAttempts < persistence.ImportSyncFailureLimit
		message := "Vocabulary is saved. Synchronization failed."
		switch {
		case receipt.SyncErrorCode.String == "MATCHING_UNSUPPORTED":
			message = "Vocabulary is saved. Automatic matching is unavailable for this language."
		case receipt.SyncFailedAttempts >= persistence.ImportSyncFailureLimit:
			message = "Vocabulary is saved. Synchronization reached its retry limit."
		}
		sync["message"] = message
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(200, gin.H{"importId": receipt.ID, "languageCode": receipt.LanguageCode,
		"created": len(receipt.CreatedIds), "updated": receipt.UpdatedCount, "skipped": receipt.SkippedCount,
		"sync": sync})
}

// Decode an already syntax-checked object using exact names. All envelope
// and row-wrapper properties are non-null. Entry metadata has its own decoder.
func confirmFields(raw json.RawMessage, fields map[string]any) (map[string]bool, error) {
	d := json.NewDecoder(bytes.NewReader(raw))
	if token, _ := d.Token(); token != json.Delim('{') {
		return nil, confirmationMessage("Expected a JSON object.")
	}
	seen := make(map[string]bool, len(fields))
	for d.More() {
		token, _ := d.Token()
		name := token.(string)
		dst, ok := fields[name]
		if !ok || seen[name] {
			return nil, confirmationMessage("Unexpected or repeated confirmation property.")
		}
		var value json.RawMessage
		if err := d.Decode(&value); err != nil || bytes.Equal(value, []byte("null")) || json.Unmarshal(value, dst) != nil {
			return nil, confirmationMessage("Invalid " + name + " in confirmation.")
		}
		seen[name] = true
	}
	return seen, nil
}

func parseImportConfirmation(raw json.RawMessage) (persistence.VocabularyImport, error) {
	var batch persistence.VocabularyImport
	var rawRows, rawTopics json.RawMessage
	fields, err := confirmFields(raw, map[string]any{"languageCode": &batch.Language, "reviewedCount": &batch.ReviewedCount,
		"appendToExisting": &batch.AppendToExisting, "rows": &rawRows, "topicIds": &rawTopics})
	if err != nil {
		return batch, err
	}
	if len(fields) != 5 || batch.ReviewedCount < 1 || batch.ReviewedCount > importEntryLimit {
		return batch, confirmationMessage("Supply all confirmation fields, a supported language, and a review count from 1 to 500.")
	}
	if !tts.SupportsLanguage(batch.Language) {
		return batch, persistence.ErrUnsupportedLanguage
	}
	td := json.NewDecoder(bytes.NewReader(rawTopics))
	if token, _ := td.Token(); token != json.Delim('[') {
		return batch, confirmationMessage("Send an array of Topic IDs.")
	}
	topicNames := []string{}
	for td.More() {
		var id string
		if len(topicNames) == vocabularyTopicLimit || td.Decode(&id) != nil {
			return batch, confirmationMessage("Send up to ten distinct Topic IDs.")
		}
		topicNames = append(topicNames, id)
	}
	batch.Topics, _ = vocabularyIDs(topicNames, 0, vocabularyTopicLimit)
	if batch.Topics == nil {
		return batch, confirmationMessage("Send up to ten distinct Topic IDs.")
	}
	for i, id := range batch.Topics {
		topicNames[i] = id.String()
	}
	slices.Sort(topicNames)

	selected, err := readImportSelection(rawRows, batch.ReviewedCount)
	if err != nil {
		return batch, err
	}
	if err := importSelectionBudget(selected); err != nil {
		return batch, err
	}
	return prepareImportIntent(batch, topicNames, selected)
}

func readImportSelection(rawRows json.RawMessage, reviewedCount int) ([]importSelection, error) {
	d := json.NewDecoder(bytes.NewReader(rawRows))
	if token, _ := d.Token(); token != json.Delim('[') {
		return nil, confirmationMessage("Send an array of selected rows.")
	}
	var selected []importSelection
	for d.More() {
		if len(selected) >= reviewedCount {
			return nil, confirmationMessage("The selection exceeds the number of reviewed rows.")
		}
		var rawRow json.RawMessage
		if err := d.Decode(&rawRow); err != nil {
			return nil, err
		}
		var row importSelection
		fields, err := confirmFields(rawRow, map[string]any{"rowId": &row.RowID, "entry": &row.Entry, "expectedAction": &row.ExpectedAction,
			"expectedId": &row.ExpectedID, "metadataToken": &row.MetadataToken})
		if err != nil {
			return nil, err
		}
		if row.RowID == nil || *row.RowID < 0 || *row.RowID >= reviewedCount || row.Entry == nil {
			return nil, confirmationMessage("Each selection needs an entry and its original review row ID.")
		}
		switch row.ExpectedAction {
		case "CREATE":
			if len(fields) != 3 {
				return nil, confirmationMessage("A create row cannot carry an existing ID or snapshot.")
			}
		case "UPDATE":
			if len(fields) != 5 {
				return nil, confirmationMessage("An update needs its existing ID and metadata snapshot.")
			}
		default:
			return nil, confirmationMessage("Choose CREATE or UPDATE for each selected row.")
		}
		selected = append(selected, row)
	}
	return selected, nil
}

type importRowError struct {
	rowID  int
	issues []importIssue
}

func (e *importRowError) Error() string {
	return fmt.Sprintf("Row %d %s: %s", e.rowID, e.issues[0].Path, e.issues[0].Message)
}

func prepareImportIntent(batch persistence.VocabularyImport, topicNames []string, selected []importSelection) (persistence.VocabularyImport, error) {
	slices.SortFunc(selected, func(a, b importSelection) int { return cmp.Compare(*a.RowID, *b.RowID) })
	keys := make(map[string]bool, len(selected))
	for i := range selected {
		row := &selected[i]
		id := *row.RowID
		if i > 0 && id == *selected[i-1].RowID {
			return batch, confirmationMessage("Select each review row only once.")
		}
		content, issues := decodeImportEntry(row.Entry)
		if len(issues) != 0 {
			return batch, &importRowError{rowID: id, issues: issues}
		}
		patch, _ := content.validatedContent()
		candidate := persistence.ImportCandidate{RowID: id, Content: patch, MetadataToken: row.MetadataToken}
		if row.ExpectedAction == "UPDATE" {
			id, ok := parseID(row.ExpectedID)
			if !ok {
				return batch, confirmationMessage("Send the reviewed vocabulary UUID.")
			}
			candidate.ExpectedID, row.ExpectedID = id, id.String()
			_, err := hex.DecodeString(row.MetadataToken)
			if err != nil || len(row.MetadataToken) != 64 || strings.ToLower(row.MetadataToken) != row.MetadataToken {
				return batch, confirmationMessage("Send the reviewed metadata snapshot.")
			}
		}
		key := patch.NormalizedWordKey.String
		if keys[key] {
			return batch, confirmationMessage("Select only one row per normalized word.")
		}
		keys[key] = true
		batch.Rows = append(batch.Rows, candidate)
		// Fixed field order, authored word spelling and omission/null/value.
		entry, err := json.Marshal(content)
		if err != nil {
			return batch, err
		}
		row.Entry = entry
	}
	canonical, err := json.Marshal([]any{"v1", batch.Language, batch.ReviewedCount, topicNames, batch.AppendToExisting, selected})
	if err != nil {
		return batch, err
	}
	sum := sha256.Sum256(canonical)
	batch.IntentHash = hex.EncodeToString(sum[:])
	return batch, nil
}

// Run from backend with go run ../scripts/practice-coverage.go.
// Test-only Go overlays measure statement-start lines and decision outcomes.
// They never change the source tree or enter a production build.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
)

func check(err error) {
	if err != nil {
		panic(err)
	}
}

func main() {
	dir, err := os.MkdirTemp("", "practice-coverage-")
	check(err)
	defer os.RemoveAll(dir)
	for _, pkg := range []string{"internal/practice", "internal/practice/scheduler"} {
		measure(pkg, dir)
	}
}

func measure(pkg, dir string) {
	files, err := filepath.Glob(pkg + "/*.go")
	check(err)
	overlay := map[string]string{}
	save := func(path string, data []byte) {
		abs, err := filepath.Abs(path)
		check(err)
		tmp := filepath.Join(dir, filepath.Base(pkg)+"-"+filepath.Base(path))
		check(os.WriteFile(tmp, data, 0600))
		overlay[abs] = tmp
	}
	lines := map[string]int{}
	branches := 0
	for _, file := range files {
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		fs := token.NewFileSet()
		f, err := parser.ParseFile(fs, file, nil, 0)
		check(err)
		call := func(name string, id int, args ...ast.Expr) *ast.CallExpr {
			return &ast.CallExpr{Fun: ast.NewIdent(name), Args: append([]ast.Expr{&ast.BasicLit{Kind: token.INT, Value: strconv.Itoa(id)}}, args...)}
		}
		condition := func(x ast.Expr) ast.Expr {
			branches += 2
			return call("probeBool", branches-2, x)
		}
		// Collect original nodes before inserting calls. Switch bodies contain clauses only.
		var blocks []*ast.BlockStmt
		var cases []*ast.CaseClause
		ast.Inspect(f, func(n ast.Node) bool {
			switch s := n.(type) {
			case *ast.IfStmt:
				s.Cond = condition(s.Cond)
			case *ast.ForStmt:
				if s.Cond != nil {
					s.Cond = condition(s.Cond)
				}
			case *ast.BlockStmt:
				blocks = append(blocks, s)
			case *ast.CaseClause:
				cases = append(cases, s)
			}
			return true
		})
		instrument := func(list []ast.Stmt) []ast.Stmt {
			var out []ast.Stmt
			for _, stmt := range list {
				if _, ok := stmt.(*ast.CaseClause); ok {
					return list
				}
				key := file + ":" + strconv.Itoa(fs.Position(stmt.Pos()).Line)
				if _, ok := lines[key]; !ok {
					lines[key] = len(lines)
				}
				out = append(out, &ast.ExprStmt{X: call("probeLine", lines[key])}, stmt)
			}
			return out
		}
		for _, b := range blocks {
			b.List = instrument(b.List)
		}
		for _, c := range cases {
			c.Body = append([]ast.Stmt{&ast.ExprStmt{X: call("probeBranch", branches)}}, instrument(c.Body)...)
			branches++
		}
		var buf bytes.Buffer
		check(format.Node(&buf, fs, f))
		save(file, buf.Bytes())
	}
	if len(lines) == 0 {
		panic("no domain files")
	}
	save(pkg+"/probes.go", []byte(fmt.Sprintf(`package %s
import "sync/atomic"
var linesHit [%d]atomic.Bool
var branchesHit [%d]atomic.Bool
func probeLine(i int){linesHit[i].Store(true)}
func probeBranch(i int){branchesHit[i].Store(true)}
func probeBool(i int,b bool)bool{if b{i++};probeBranch(i);return b}
`, filepath.Base(pkg), len(lines), branches)))
	save(pkg+"/probes_test.go", []byte(fmt.Sprintf(`package %s
import ("fmt";"os";"testing")
func TestMain(m *testing.M){
 code:=m.Run()
 l,b:=0,0
 for i:=range linesHit{if linesHit[i].Load(){l++}}
 for i:=range branchesHit{if branchesHit[i].Load(){b++}}
 fmt.Println("lines",l,"/",len(linesHit),"branches",b,"/",len(branchesHit))
 if 100*l < 80*len(linesHit) || 100*b < 75*len(branchesHit){code=1}
 os.Exit(code)
}
`, filepath.Base(pkg))))
	raw, err := json.Marshal(map[string]any{"Replace": overlay})
	check(err)
	path := filepath.Join(dir, "overlay.json")
	check(os.WriteFile(path, raw, 0600))
	cmd := exec.Command("go", "test", "-count=1", "-v", "-overlay="+path, "./"+pkg)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	check(cmd.Run())
}

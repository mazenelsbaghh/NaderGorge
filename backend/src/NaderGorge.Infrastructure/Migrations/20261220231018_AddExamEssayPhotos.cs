using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NaderGorge.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddExamEssayPhotos : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "PhotoIdsJson",
                table: "student_exam_drafts",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "PhotoId",
                table: "essay_submissions",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "exam_essay_photos",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    AttemptId = table.Column<Guid>(type: "uuid", nullable: false),
                    RevisionId = table.Column<Guid>(type: "uuid", nullable: false),
                    ExamQuestionId = table.Column<Guid>(type: "uuid", nullable: false),
                    Jpeg = table.Column<byte[]>(type: "bytea", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_exam_essay_photos", x => x.Id);
                    table.ForeignKey(
                        name: "FK_exam_essay_photos_student_exam_attempts_AttemptId",
                        column: x => x.AttemptId,
                        principalTable: "student_exam_attempts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_essay_submissions_PhotoId",
                table: "essay_submissions",
                column: "PhotoId");

            migrationBuilder.CreateIndex(
                name: "IX_exam_essay_photos_AttemptId_RevisionId_ExamQuestionId",
                table: "exam_essay_photos",
                columns: new[] { "AttemptId", "RevisionId", "ExamQuestionId" });

            migrationBuilder.AddForeignKey(
                name: "FK_essay_submissions_exam_essay_photos_PhotoId",
                table: "essay_submissions",
                column: "PhotoId",
                principalTable: "exam_essay_photos",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_essay_submissions_exam_essay_photos_PhotoId",
                table: "essay_submissions");

            migrationBuilder.DropTable(
                name: "exam_essay_photos");

            migrationBuilder.DropIndex(
                name: "IX_essay_submissions_PhotoId",
                table: "essay_submissions");

            migrationBuilder.DropColumn(
                name: "PhotoIdsJson",
                table: "student_exam_drafts");

            migrationBuilder.DropColumn(
                name: "PhotoId",
                table: "essay_submissions");
        }
    }
}

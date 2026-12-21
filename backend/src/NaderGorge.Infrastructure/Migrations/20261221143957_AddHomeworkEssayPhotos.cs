using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NaderGorge.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddHomeworkEssayPhotos : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "PhotoId",
                table: "homework_answers",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "homework_essay_photos",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    SubmissionId = table.Column<Guid>(type: "uuid", nullable: false),
                    RevisionId = table.Column<Guid>(type: "uuid", nullable: false),
                    QuestionId = table.Column<Guid>(type: "uuid", nullable: false),
                    Jpeg = table.Column<byte[]>(type: "bytea", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_homework_essay_photos", x => x.Id);
                    table.ForeignKey(
                        name: "FK_homework_essay_photos_homework_submissions_SubmissionId",
                        column: x => x.SubmissionId,
                        principalTable: "homework_submissions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_homework_answers_PhotoId",
                table: "homework_answers",
                column: "PhotoId");

            migrationBuilder.CreateIndex(
                name: "IX_homework_essay_photos_SubmissionId_RevisionId_QuestionId",
                table: "homework_essay_photos",
                columns: new[] { "SubmissionId", "RevisionId", "QuestionId" });

            migrationBuilder.AddForeignKey(
                name: "FK_homework_answers_homework_essay_photos_PhotoId",
                table: "homework_answers",
                column: "PhotoId",
                principalTable: "homework_essay_photos",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_homework_answers_homework_essay_photos_PhotoId",
                table: "homework_answers");

            migrationBuilder.DropTable(
                name: "homework_essay_photos");

            migrationBuilder.DropIndex(
                name: "IX_homework_answers_PhotoId",
                table: "homework_answers");

            migrationBuilder.DropColumn(
                name: "PhotoId",
                table: "homework_answers");
        }
    }
}

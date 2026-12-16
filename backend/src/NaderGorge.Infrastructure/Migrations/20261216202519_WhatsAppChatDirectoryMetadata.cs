using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NaderGorge.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class WhatsAppChatDirectoryMetadata : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "SenderDisplayName",
                table: "live_support_whatsapp_messages",
                type: "character varying(120)",
                maxLength: 120,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsGroup",
                table: "live_support_whatsapp_bindings",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<long>(
                name: "PinnedAt",
                table: "live_support_whatsapp_bindings",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "EventType",
                table: "live_support_baileys_callbacks",
                type: "character varying(32)",
                maxLength: 32,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SenderDisplayName",
                table: "live_support_whatsapp_messages");

            migrationBuilder.DropColumn(
                name: "IsGroup",
                table: "live_support_whatsapp_bindings");

            migrationBuilder.DropColumn(
                name: "PinnedAt",
                table: "live_support_whatsapp_bindings");

            migrationBuilder.DropColumn(
                name: "EventType",
                table: "live_support_baileys_callbacks");
        }
    }
}

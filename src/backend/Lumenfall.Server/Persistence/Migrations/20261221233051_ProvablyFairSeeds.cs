using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Lumenfall.Server.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ProvablyFairSeeds : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ClientSeed",
                table: "Rounds",
                type: "TEXT",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ServerSeed",
                table: "Rounds",
                type: "TEXT",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ClientSeed",
                table: "Players",
                type: "TEXT",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "NextServerSeed",
                table: "Players",
                type: "TEXT",
                maxLength: 64,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ClientSeed",
                table: "Rounds");

            migrationBuilder.DropColumn(
                name: "ServerSeed",
                table: "Rounds");

            migrationBuilder.DropColumn(
                name: "ClientSeed",
                table: "Players");

            migrationBuilder.DropColumn(
                name: "NextServerSeed",
                table: "Players");
        }
    }
}

 Set up a new local Prisma Postgres `prisma dev`-ready project
      $ prisma init

      Start a local Prisma Postgres server for development
      $ prisma dev

      Generate artifacts (e.g. Prisma Client)
      $ prisma generate

      Browse your data
      $ prisma studio

      Create migrations from your Prisma schema, apply them to the database, generate artifacts (e.g. Prisma Client)
      $ prisma migrate dev

      Pull the schema from an existing database, updating the Prisma schema
      $ prisma db pull

      Push the Prisma schema state to the database
      $ prisma db push

      Validate your Prisma schema
      $ prisma validate

      Format your Prisma schema
      $ prisma format

      Display Prisma version info
      $ prisma version

      Display Prisma debug info
      $ prisma debug


      neon ===
      # This creates the tables in Neon and generates the Prisma Client
      npx prisma migrate dev --name init

      # This opens a UI at http://localhost:5555
        npx prisma studio

        # If you run into issues or just want to be 100% sure the connection is "alive," use these:
     npx prisma db pull
     # If you change your schema and just want Neon to match it immediately (caution: this can reset data in dev):
     npx prisma db push
     # To regenerate the client (after updating your config/prisma.js):
     npx prisma generate
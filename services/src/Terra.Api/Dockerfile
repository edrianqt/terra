# Build from the services/ directory:  docker build -f src/Terra.Api/Dockerfile -t terra-api .
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY global.json Terra.slnx ./
COPY src/Terra.Core/Terra.Core.csproj src/Terra.Core/
COPY src/Terra.Api/Terra.Api.csproj src/Terra.Api/
RUN dotnet restore src/Terra.Api/Terra.Api.csproj
COPY src/ src/
RUN dotnet publish src/Terra.Api/Terra.Api.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
USER $APP_UID
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "Terra.Api.dll"]
